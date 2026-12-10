import { createApi } from './bootstrap.js';

const { app, env } = await createApi();
app.enableShutdownHooks();
await app.listen(env.port, env.host);
