import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

const N = 32768;
const R = 8;
const P = 1;
const KEY_BYTES = 64;
/** scrypt needs about 128 * N * r bytes; Node's default limit is just below what N = 32768 takes. */
const MAX_MEM = 96 * 1024 * 1024;

function derive(password: string, salt: Buffer, n: number, r: number, p: number, bytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, bytes, { N: n, r, p, maxmem: MAX_MEM }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/**
 * Passwords are stored as `scrypt$N$r$p$salt$hash`. The parameters travel with
 * the hash, so they can be raised later without invalidating existing passwords.
 */
@Injectable()
export class PasswordService {
  /** A hash nobody's password matches, so an unknown user costs as much time as a wrong password. */
  private dummy: Promise<string> | null = null;

  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt, N, R, P, KEY_BYTES);
    return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const [scheme, n, r, p, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'base64');
    const key = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p), expected.length);
    return timingSafeEqual(key, expected);
  }

  /** Spend the time of a verification without a user to verify against. */
  async verifyNobody(password: string): Promise<void> {
    this.dummy ??= this.hash(randomBytes(16).toString('hex'));
    await this.verify(password, await this.dummy);
  }
}
