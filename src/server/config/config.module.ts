import { Global, Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { ServerConfig } from './server-config.ts';
import type { ServerOptions } from './server-config.ts';

/** Makes the server's settings injectable everywhere as `ServerConfig`. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(options: ServerOptions): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: ServerConfig, useValue: new ServerConfig(options) }],
      exports: [ServerConfig],
    };
  }
}
