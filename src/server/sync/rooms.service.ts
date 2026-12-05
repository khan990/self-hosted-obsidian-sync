import { Injectable } from '@nestjs/common';
import type { WebSocket } from 'ws';

/** One connected device. `vault` is null until its `hello` has been accepted. */
export interface Client {
  ws: WebSocket;
  vault: string | null;
  device: string;
  /** Cleared when a heartbeat ping goes out, set again by anything the device sends. */
  alive: boolean;
}

/** Who is connected, and which devices share a vault (a "room"). */
@Injectable()
export class RoomsService {
  private readonly clients = new Map<WebSocket, Client>();
  private readonly rooms = new Map<string, Set<Client>>();

  connect(ws: WebSocket): Client {
    const client: Client = { ws, vault: null, device: '', alive: true };
    this.clients.set(ws, client);
    return client;
  }

  get(ws: WebSocket): Client | undefined {
    return this.clients.get(ws);
  }

  join(client: Client, vault: string, device: string): void {
    client.vault = vault;
    client.device = device;
    let room = this.rooms.get(vault);
    if (!room) this.rooms.set(vault, (room = new Set()));
    room.add(client);
  }

  disconnect(ws: WebSocket): void {
    const client = this.clients.get(ws);
    if (!client) return;
    this.clients.delete(ws);
    if (!client.vault) return;
    const room = this.rooms.get(client.vault);
    room?.delete(client);
    if (room?.size === 0) this.rooms.delete(client.vault);
  }

  /** The devices in a vault, the asking one included. */
  members(vault: string): Iterable<Client> {
    return this.rooms.get(vault) ?? [];
  }

  /** Every device that has joined a vault. */
  *joined(): Iterable<Client> {
    for (const room of this.rooms.values()) yield* room;
  }
}
