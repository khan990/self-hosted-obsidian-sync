import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import type { WebSocket } from 'ws';
import { HASH_RE, INLINE_MAX_BYTES, VAULT_RE, validPath } from '@vaultsync/core/protocol';
import type { ClientMsg, ServerMsg } from '@vaultsync/core/protocol';
import { DevicesService } from '../accounts/devices.service.ts';
import { MembershipService, canWrite } from '../accounts/membership.service.ts';
import { ServerConfig } from '../config/server-config.ts';
import { BlobService } from '../storage/blob.service.ts';
import { StoreService } from '../storage/store.service.ts';
import { RoomsService } from './rooms.service.ts';

type Hello = Extract<ClientMsg, { t: 'hello' }>;
type Push = Extract<ClientMsg, { t: 'push' }>;

/** A device must say hello within this time of connecting. */
const HELLO_TIMEOUT_MS = 10_000;
const HEARTBEAT_MS = 30_000;

/**
 * The live side of sync, on `/ws`: a device joins a vault with `hello`, then
 * sends `push` messages and receives every accepted `change` in its vault.
 * Each handler below is named after the `t` field of the message it handles.
 */
@WebSocketGateway({ path: '/ws' })
export class SyncGateway implements OnGatewayConnection<WebSocket>, OnGatewayDisconnect<WebSocket>, OnModuleInit, OnModuleDestroy {
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly helloTimers = new Map<WebSocket, NodeJS.Timeout>();

  constructor(
    private readonly devices: DevicesService,
    private readonly membership: MembershipService,
    private readonly store: StoreService,
    private readonly blobs: BlobService,
    private readonly rooms: RoomsService,
    private readonly config: ServerConfig,
  ) {}

  onModuleInit(): void {
    // Ping every joined device; one that has sent nothing since the last ping is gone.
    this.heartbeat = setInterval(() => {
      for (const client of this.rooms.joined()) {
        if (!client.alive) client.ws.terminate();
        else {
          client.alive = false;
          client.ws.ping();
        }
      }
    }, HEARTBEAT_MS);
  }

  onModuleDestroy(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const timer of this.helloTimers.values()) clearTimeout(timer);
    this.helloTimers.clear();
  }

  handleConnection(ws: WebSocket, request?: IncomingMessage): void {
    const client = this.rooms.connect(ws, request?.socket?.remoteAddress ?? null);
    const markAlive = (): void => {
      client.alive = true;
    };
    ws.on('pong', markAlive);
    ws.on('message', markAlive);
    ws.on('error', () => ws.terminate());
    this.helloTimers.set(
      ws,
      setTimeout(() => {
        if (!client.session) ws.close();
      }, HELLO_TIMEOUT_MS),
    );
  }

  handleDisconnect(ws: WebSocket): void {
    clearTimeout(this.helloTimers.get(ws));
    this.helloTimers.delete(ws);
    const client = this.rooms.disconnect(ws);
    if (client) this.devices.seen(client.session.device.id);
  }

  @SubscribeMessage('ping')
  onPing(): ServerMsg {
    return { t: 'pong' };
  }

  @SubscribeMessage('hello')
  onHello(@ConnectedSocket() ws: WebSocket, @MessageBody() msg: Hello): void {
    this.guarded(ws, () => {
      const client = this.rooms.get(ws);
      if (!client || client.session) return;
      const refuse = (message: string): void => {
        this.send(ws, { t: 'error', message });
        ws.close();
      };
      const identity = this.devices.resolve(msg.token);
      if (!identity) return refuse('invalid token');
      // One answer for a malformed name, an unknown vault and a vault the user
      // is not a member of, so the reply does not reveal which vaults exist.
      const role = typeof msg.vault === 'string' && VAULT_RE.test(msg.vault) ? this.membership.role(msg.vault, identity.user) : null;
      const vault = role ? this.store.vault(msg.vault) : null;
      if (!role || !vault) return refuse('no access to vault');

      // A device from another epoch, or one ahead of the server, gets every head.
      const known = msg.epoch === vault.epoch && Number.isSafeInteger(msg.since) && msg.since <= vault.seq;
      // The device's name comes from its token; what the message claims is ignored.
      this.rooms.join(client, { vault: msg.vault, user: identity.user, device: identity.device, joinedAt: Date.now() });
      this.devices.seen(identity.device.id);
      this.send(ws, {
        t: 'welcome',
        epoch: vault.epoch,
        seq: vault.seq,
        changes: this.store.headsSince(msg.vault, known ? msg.since : 0),
        role,
      });
      this.config.log(`${identity.user}/${identity.device.name} joined ${msg.vault}`);
    });
  }

  @SubscribeMessage('push')
  async onPush(@ConnectedSocket() ws: WebSocket, @MessageBody() msg: Push): Promise<void> {
    await this.guarded(ws, async () => {
      const client = this.rooms.get(ws);
      const session = client?.session;
      if (!client || !session || client.closing) {
        ws.close();
        return;
      }
      const vault = session.vault;
      const hashOk = (h: unknown): boolean => h === null || (typeof h === 'string' && HASH_RE.test(h));
      if (
        !Number.isSafeInteger(msg.id) ||
        !validPath(msg.path) ||
        !hashOk(msg.hash) ||
        !hashOk(msg.parent) ||
        !Number.isFinite(msg.size) ||
        !Number.isFinite(msg.mtime)
      ) {
        this.send(ws, { t: 'reject', id: Number(msg.id) || 0, reason: 'bad-request' });
        return;
      }
      // Looked up on every push, so a role changed while the device is connected applies at once.
      const role = this.membership.role(vault, session.user);
      if (!role) {
        ws.close();
        return;
      }
      if (!canWrite(role)) {
        // Before any content is stored.
        this.send(ws, { t: 'reject', id: msg.id, reason: 'read-only' });
        return;
      }
      let inline: string | undefined;
      if (msg.hash && typeof msg.data === 'string') {
        // Small file sent inside the message: verify it and store it as a blob,
        // so devices that catch up later can still download it.
        const body = Buffer.from(msg.data, 'base64');
        if (body.length > INLINE_MAX_BYTES || createHash('sha256').update(body).digest('hex') !== msg.hash) {
          this.send(ws, { t: 'reject', id: msg.id, reason: 'bad-request' });
          return;
        }
        if (!(await this.blobs.exists(vault, msg.hash))) await this.blobs.write(vault, msg.hash, body);
        inline = msg.data;
      } else if (msg.hash && !(await this.blobs.exists(vault, msg.hash))) {
        this.send(ws, { t: 'reject', id: msg.id, reason: 'missing-blob' });
        return;
      }
      const result = this.store.push(
        vault,
        { user: session.user, device: session.device.name, deviceId: session.device.id },
        {
          path: msg.path,
          parent: msg.parent,
          hash: msg.hash,
          size: Math.floor(msg.size),
          mtime: Math.floor(msg.mtime),
        },
      );
      if (!result.ok) {
        this.send(ws, { t: 'reject', id: msg.id, reason: 'conflict', head: result.head });
        return;
      }
      if (result.change) {
        // Everyone, including the sender, sees changes in sequence order.
        const text = JSON.stringify({ t: 'change', change: result.change } satisfies ServerMsg);
        const withData =
          inline === undefined
            ? text
            : JSON.stringify({ t: 'change', change: { ...result.change, data: inline } } satisfies ServerMsg);
        for (const peer of this.rooms.members(vault)) {
          // The sender already has the content.
          if (peer.ws.readyState === peer.ws.OPEN) peer.ws.send(peer === client ? text : withData);
        }
      }
      this.send(ws, { t: 'ack', id: msg.id, seq: result.seq });
    });
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  /** A handler that fails drops the connection; the device reconnects and catches up. */
  private async guarded(ws: WebSocket, handler: () => void | Promise<void>): Promise<void> {
    try {
      await handler();
    } catch (err) {
      this.config.log(`ws error: ${err instanceof Error ? err.message : err}`);
      ws.close();
    }
  }
}
