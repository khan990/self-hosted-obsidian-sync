import { Injectable } from '@nestjs/common';
import type { WebSocket } from 'ws';
import type { Device } from '../accounts/devices.service.ts';

/** What is known about a connection once its `hello` has been accepted. */
export interface Session {
  vault: string;
  user: string;
  device: Device;
  joinedAt: number;
}

/** One connection. `session` is null until its `hello` has been accepted. */
export interface Client {
  ws: WebSocket;
  session: Session | null;
  /** Where the connection came from, as the server sees it. */
  address: string | null;
  /** Cleared when a heartbeat ping goes out, set again by anything the device sends. */
  alive: boolean;
  /** Set when the server has decided to drop the connection; nothing more is accepted from it. */
  closing: boolean;
}

export type JoinedClient = Client & { session: Session };

/** Who is connected, and which devices share a vault (a "room"). */
@Injectable()
export class RoomsService {
  private readonly clients = new Map<WebSocket, Client>();
  private readonly rooms = new Map<string, Set<JoinedClient>>();

  connect(ws: WebSocket, address: string | null): Client {
    const client: Client = { ws, session: null, address, alive: true, closing: false };
    this.clients.set(ws, client);
    return client;
  }

  get(ws: WebSocket): Client | undefined {
    return this.clients.get(ws);
  }

  join(client: Client, session: Session): void {
    client.session = session;
    let room = this.rooms.get(session.vault);
    if (!room) this.rooms.set(session.vault, (room = new Set()));
    room.add(client as JoinedClient);
  }

  /** Forget a connection. Returns it when it had joined a vault. */
  disconnect(ws: WebSocket): JoinedClient | null {
    const client = this.clients.get(ws);
    if (!client) return null;
    this.clients.delete(ws);
    if (!client.session) return null;
    const room = this.rooms.get(client.session.vault);
    room?.delete(client as JoinedClient);
    if (room?.size === 0) this.rooms.delete(client.session.vault);
    return client as JoinedClient;
  }

  /** The devices in a vault, the asking one included. */
  members(vault: string): Iterable<JoinedClient> {
    return this.rooms.get(vault) ?? [];
  }

  /** Every connection that has joined a vault. */
  *joined(): Iterable<JoinedClient> {
    for (const room of this.rooms.values()) yield* room;
  }

  /** Close what a revoked or replaced token had joined. */
  closeDevice(deviceId: number): void {
    this.closeWhere((s) => s.device.id === deviceId);
  }

  /** Close everything a user has open, e.g. when the user is disabled. */
  closeUser(user: string): void {
    this.closeWhere((s) => s.user === user);
  }

  /** Close a user's connections to one vault, e.g. when their membership is removed. */
  closeUserInVault(user: string, vault: string): void {
    this.closeWhere((s) => s.user === user && s.vault === vault);
  }

  private closeWhere(match: (session: Session) => boolean): void {
    // Collected first: closing a socket removes it from the room being iterated.
    const matching = [...this.joined()].filter((client) => match(client.session));
    for (const client of matching) {
      // Out of the room at once, so it gets no further changes; `disconnect` follows when the socket closes.
      this.rooms.get(client.session.vault)?.delete(client);
      client.closing = true;
      client.ws.close();
    }
  }
}
