import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ServerConfig } from '../config/server-config.ts';

/** Checks the one shared token. Hashing both sides first makes the comparison constant-time for any length. */
@Injectable()
export class TokenService {
  private readonly expected: Buffer;

  constructor(config: ServerConfig) {
    this.expected = createHash('sha256').update(config.token).digest();
  }

  matches(token: unknown): boolean {
    return typeof token === 'string' && timingSafeEqual(createHash('sha256').update(token).digest(), this.expected);
  }
}
