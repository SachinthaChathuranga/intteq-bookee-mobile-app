import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Server } from 'node:http';
import { Database } from '../../database/database.js';
import { SessionService } from '../auth/session.service.js';
import { SalonRealtime } from './realtime.service.js';
import { attachSalonRealtime } from './realtime.socket.js';

@Injectable()
export class SalonRealtimeLifecycle implements OnModuleDestroy {
  private detach?: () => void;

  constructor(private readonly adapter: HttpAdapterHost, private readonly sessions: SessionService,
    private readonly database: Database, private readonly events: SalonRealtime) {}

  attach() {
    const server = this.adapter.httpAdapter.getHttpServer() as Server;
    this.detach = attachSalonRealtime(server, this.sessions, this.database, this.events);
  }

  onModuleDestroy() {
    this.detach?.();
  }
}
