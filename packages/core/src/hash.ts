/** SHA-256 as lowercase hex. Uses WebCrypto, so it runs in Obsidian (desktop and mobile) and Node. */
export async function sha256(data: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}
