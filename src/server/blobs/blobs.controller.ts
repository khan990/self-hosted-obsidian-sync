import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  Get,
  Head,
  HttpCode,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Put,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { HASH_RE, VAULT_RE } from '../../core/protocol.ts';
import { BearerGuard } from '../auth/bearer.guard.ts';
import { ServerConfig } from '../config/server-config.ts';
import { BlobService } from '../storage/blob.service.ts';

/** Upload and download of file contents by hash. Used for files too large to travel inside a WebSocket message. */
@Controller('v/:vault/blob/:hash')
@UseGuards(BearerGuard)
export class BlobsController {
  constructor(
    private readonly blobs: BlobService,
    private readonly config: ServerConfig,
  ) {}

  @Head()
  async check(@Param('vault') vault: string, @Param('hash') hash: string, @Res() res: Response): Promise<void> {
    const size = await this.sizeOrThrow(vault, hash);
    res.status(200).set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) }).end();
  }

  @Get()
  async download(@Param('vault') vault: string, @Param('hash') hash: string): Promise<StreamableFile> {
    const size = await this.sizeOrThrow(vault, hash);
    return new StreamableFile(this.blobs.read(vault, hash), { type: 'application/octet-stream', length: size });
  }

  @Put()
  @HttpCode(201)
  async upload(
    @Param('vault') vault: string,
    @Param('hash') hash: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    this.validate(vault, hash);
    const tooLarge = (): PayloadTooLargeException => {
      // The rest of the body is not read, so the connection cannot be reused.
      res.set('Connection', 'close');
      return new PayloadTooLargeException();
    };
    if (Number(req.headers['content-length']) > this.config.maxBlobBytes) throw tooLarge();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > this.config.maxBlobBytes) throw tooLarge();
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (createHash('sha256').update(body).digest('hex') !== hash) {
      throw new BadRequestException('content does not match hash');
    }
    await this.blobs.write(vault, hash, body);
  }

  private validate(vault: string, hash: string): void {
    if (!VAULT_RE.test(vault) || !HASH_RE.test(hash)) throw new NotFoundException();
  }

  private async sizeOrThrow(vault: string, hash: string): Promise<number> {
    this.validate(vault, hash);
    const size = await this.blobs.size(vault, hash);
    if (size === null) throw new NotFoundException();
    return size;
  }
}
