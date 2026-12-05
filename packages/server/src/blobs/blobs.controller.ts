import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  ForbiddenException,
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
import { HASH_RE, VAULT_RE } from '@vaultsync/core/protocol';
import type { Role } from '@vaultsync/core/protocol';
import type { Identity } from '../accounts/devices.service.ts';
import { MembershipService, canWrite } from '../accounts/membership.service.ts';
import { BearerGuard, Who } from '../auth/bearer.guard.ts';
import { ServerConfig } from '../config/server-config.ts';
import { BlobService } from '../storage/blob.service.ts';

/**
 * Upload and download of file contents by hash. Used for files too large to travel inside a WebSocket message.
 * Only members of the vault get an answer other than 404, and only owners and editors may upload.
 */
@Controller('v/:vault/blob/:hash')
@UseGuards(BearerGuard)
export class BlobsController {
  constructor(
    private readonly blobs: BlobService,
    private readonly membership: MembershipService,
    private readonly config: ServerConfig,
  ) {}

  @Head()
  async check(
    @Param('vault') vault: string,
    @Param('hash') hash: string,
    @Who() who: Identity,
    @Res() res: Response,
  ): Promise<void> {
    const size = await this.sizeOrThrow(vault, hash, who);
    res.status(200).set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) }).end();
  }

  @Get()
  async download(
    @Param('vault') vault: string,
    @Param('hash') hash: string,
    @Who() who: Identity,
  ): Promise<StreamableFile> {
    const size = await this.sizeOrThrow(vault, hash, who);
    return new StreamableFile(this.blobs.read(vault, hash), { type: 'application/octet-stream', length: size });
  }

  @Put()
  @HttpCode(201)
  async upload(
    @Param('vault') vault: string,
    @Param('hash') hash: string,
    @Who() who: Identity,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    if (!canWrite(this.validate(vault, hash, who))) throw new ForbiddenException('this vault is read-only for you');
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

  /** The caller's role in the vault. Anything they may not know about is a 404. */
  private validate(vault: string, hash: string, who: Identity): Role {
    if (!VAULT_RE.test(vault) || !HASH_RE.test(hash)) throw new NotFoundException();
    const role = this.membership.role(vault, who.user);
    if (!role) throw new NotFoundException();
    return role;
  }

  private async sizeOrThrow(vault: string, hash: string, who: Identity): Promise<number> {
    this.validate(vault, hash, who);
    const size = await this.blobs.size(vault, hash);
    if (size === null) throw new NotFoundException();
    return size;
  }
}
