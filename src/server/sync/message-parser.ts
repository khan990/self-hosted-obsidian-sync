/**
 * Nest's WebSocket adapter expects messages shaped `{ event, data }`. VaultSync's
 * wire protocol names the message type in a `t` field instead, so this maps one
 * to the other: the handler for `t` receives the whole message.
 * Anything that is not such a message is dropped without a reply.
 */
export function parseMessage(raw: unknown): { event: string; data: unknown } | void {
  try {
    const message: unknown = JSON.parse(String(raw));
    if (typeof message !== 'object' || message === null) return;
    const type = (message as { t?: unknown }).t;
    if (typeof type === 'string') return { event: type, data: message };
  } catch {
    // not JSON
  }
}
