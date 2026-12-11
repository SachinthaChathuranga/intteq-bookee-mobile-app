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

export function attachSalonRealtime(server: Server, sessions: SessionService, database: Database, events: SalonRealtime) {
  const listener = new WebSocketServer({ noServer: true, maxPayload: 512 });
  const subscribers = new Map<WebSocket, { userId: string; branchId: string | null; request: IncomingMessage; alive: boolean }>();
  const deny = (socket: Duplex, response: string) => socket.end(`HTTP/1.1 ${response}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);

  const upgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname !== route) return deny(socket, '404 Not Found');
      const branchId = url.searchParams.get('branchId');
      if (branchId && !branchPattern.test(branchId)) return deny(socket, '400 Bad Request');
      const user = await sessions.authorize(request.headers.authorization);
      if (branchId) await requireBranch(database, user.userId, branchId, subscriberRoles);
      if (socket.destroyed) return;
      listener.handleUpgrade(request, socket, head, (client) => {
        subscribers.set(client, { userId: user.userId, branchId, request, alive: true });
        client.on('pong', () => { const room = subscribers.get(client); if (room) room.alive = true; });
        client.on('error', () => client.terminate());
        client.on('close', () => subscribers.delete(client));
        client.send(JSON.stringify({ type: 'connected' }));
      });
    } catch {
      if (!socket.destroyed) deny(socket, '403 Forbidden');
    }
  };
  server.on('upgrade', upgrade);
  const unsubscribeSuspensions = sessions.onAccountSuspended((userId) => {
    for (const [client, room] of subscribers) {
      if (room.userId === userId) client.close(1008);
    }
  });
  const unsubscribe = events.subscribe((event) => {
    for (const [client, room] of subscribers) {
      if (client.readyState !== WebSocket.OPEN) continue;
      const personalEvent = event.customerIds?.includes(room.userId);
      if (!personalEvent && room.branchId !== event.branchId) continue;
      void sessions.authorize(room.request.headers.authorization).then(async () => {
        if (!personalEvent) await requireBranch(database, room.userId, event.branchId, subscriberRoles);
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: event.type, branchId: event.branchId }));
      }).catch(() => client.close(1008));
    }
  });
  const heartbeat = setInterval(() => {
    for (const [client, room] of subscribers) {
      if (!room.alive) {
        client.terminate();
        continue;
      }
      room.alive = false;
      client.ping();
      void sessions.authorize(room.request.headers.authorization).catch(() => client.close(1008));
    }
  }, 30_000);
  heartbeat.unref();

  return () => {
    clearInterval(heartbeat);
    unsubscribe();
    unsubscribeSuspensions();
    server.off('upgrade', upgrade);
    for (const client of subscribers.keys()) client.terminate();
    subscribers.clear();
    listener.close();
  };
}
