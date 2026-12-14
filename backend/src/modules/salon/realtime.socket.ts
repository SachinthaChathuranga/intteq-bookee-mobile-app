import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { Database } from '../../database/database.js';
import { SessionService } from '../auth/session.service.js';
import { requireBranch } from './branch-access.js';
import { SalonRealtime } from './realtime.service.js';

const route = '/api/v1/realtime';
const branchPattern = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const subscriberRoles = ['OWNER', 'MANAGER', 'RECEPTIONIST', 'BARBER'] as const;
const maxSocketsPerUser = 8;

interface Subscriber {
  userId: string;
  sessionId: string;
  branchId: string | null;
  authHeader: string;
  alive: boolean;
}

export function attachSalonRealtime(server: Server, sessions: SessionService, database: Database, events: SalonRealtime) {
  const listener = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  const subscribers = new Map<WebSocket, Subscriber>();
  const deny = (socket: Duplex, response: string) => socket.end(`HTTP/1.1 ${response}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);

  const upgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    let authorized = false;
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname !== route) return deny(socket, '404 Not Found');
      const hasBranch = url.searchParams.has('branchId');
      const branchId = url.searchParams.get('branchId');
      if (hasBranch && (!branchId || !branchPattern.test(branchId))) return deny(socket, '400 Bad Request');
      const authHeader = request.headers.authorization ?? '';
      const user = await sessions.authorize(authHeader);
      authorized = true;
      if (branchId) await requireBranch(database, user.userId, branchId, subscriberRoles);
      if (socket.destroyed) return;
      listener.handleUpgrade(request, socket, head, (client) => {
        const existingForUser: WebSocket[] = [];
        for (const [sock, room] of subscribers) {
          if (room.userId === user.userId) existingForUser.push(sock);
        }
        while (existingForUser.length >= maxSocketsPerUser) {
          const oldest = existingForUser.shift();
          oldest?.close(1008);
          if (oldest) subscribers.delete(oldest);
        }
        subscribers.set(client, { userId: user.userId, sessionId: user.sessionId, branchId, authHeader, alive: true });
        client.on('pong', () => { const room = subscribers.get(client); if (room) room.alive = true; });
        client.on('message', (data) => {
          const room = subscribers.get(client);
          if (!room) return;
          try {
            const payload = JSON.parse(String(data)) as { type?: unknown; token?: unknown };
            if (payload.type !== 'auth' || typeof payload.token !== 'string' || !payload.token.trim()) return;
            const nextHeader = `Bearer ${payload.token.trim()}`;
            void sessions.authorize(nextHeader).then(async (next) => {
              if (next.userId !== room.userId) throw new Error('User mismatch');
              if (room.branchId) await requireBranch(database, next.userId, room.branchId, subscriberRoles);
              room.authHeader = nextHeader;
              room.sessionId = next.sessionId;
              room.alive = true;
              if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: 'authenticated' }));
            }).catch(() => client.close(1008));
          } catch {
            // Ignore malformed client frames.
          }
        });
        client.on('error', () => client.terminate());
        client.on('close', () => subscribers.delete(client));
        client.send(JSON.stringify({ type: 'connected' }));
      });
    } catch {
      if (!socket.destroyed) deny(socket, authorized ? '403 Forbidden' : '401 Unauthorized');
    }
  };
  server.on('upgrade', upgrade);
  const unsubscribeSuspensions = sessions.onAccountSuspended((userId) => {
    for (const [client, room] of subscribers) {
      if (room.userId === userId) client.close(1008);
    }
  });
  const unsubscribeRevocations = sessions.onSessionRevoked((sessionId) => {
    for (const [client, room] of subscribers) {
      if (room.sessionId === sessionId) client.close(1008);
    }
  });
  const unsubscribe = events.subscribe((event) => {
    for (const [client, room] of subscribers) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const personalEvent = event.customerIds?.includes(room.userId);
      if (!personalEvent && room.branchId !== event.branchId) continue;
      void sessions.authorize(room.authHeader).then(async () => {
        if (!personalEvent) await requireBranch(database, room.userId, event.branchId, subscriberRoles);
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: event.type, branchId: event.branchId }));
      }).catch(() => client.close(1008));
    }
  });
  const heartbeat = setInterval(() => {
    const authChecks = new Map<string, Promise<unknown>>();
    for (const [client, room] of subscribers) {
      if (!room.alive) {
        client.terminate();
        continue;
      }
      room.alive = false;
      client.ping();
      let check = authChecks.get(room.authHeader);
      if (!check) {
        check = sessions.authorize(room.authHeader);
        authChecks.set(room.authHeader, check);
      }
      void check.catch(() => client.close(1008));
    }
  }, 30_000);
  heartbeat.unref();

  return () => {
    clearInterval(heartbeat);
    unsubscribe();
    unsubscribeSuspensions();
    unsubscribeRevocations();
    server.off('upgrade', upgrade);
    for (const client of subscribers.keys()) client.terminate();
    subscribers.clear();
    listener.close();
  };
}
