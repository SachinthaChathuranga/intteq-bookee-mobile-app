import type { Server } from 'node:http';
import { createApi } from './bootstrap.js';

const { app, env } = await createApi();
app.enableShutdownHooks();
const server = app.getHttpServer() as Server;
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
await app.listen(env.port, env.host);
