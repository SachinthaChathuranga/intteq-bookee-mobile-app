import { DurableObject } from 'cloudflare:workers';

const port = 8080;
const publicKeys = [
  'APP_NAME', 'AUTH_ISSUER', 'SWAGGER_ENABLED', 'GOOGLE_CLIENT_IDS', 'APPLE_CLIENT_IDS', 'WEB_ORIGINS',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'EMAIL_FROM', 'SMS_PROVIDER',
  'NOTIFY_LK_USER_ID', 'NOTIFY_LK_SENDER_ID', 'EXPO_PUSH_ENABLED',
];
const secretKeys = ['DATABASE_URL', 'AUTH_TOKEN_SECRET', 'AUTH_CODE_SECRET', 'SMTP_PASSWORD', 'NOTIFY_LK_API_KEY', 'EXPO_PUSH_ACCESS_TOKEN'];
const requiredKeys = ['APP_NAME', 'AUTH_ISSUER', 'DATABASE_URL', 'AUTH_TOKEN_SECRET', 'AUTH_CODE_SECRET'];

const unavailable = () => new Response(JSON.stringify({ code: 'SERVICE_UNAVAILABLE', message: 'API unavailable' }), {
  status: 503,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export class BookeeContainer extends DurableObject {
  starting;
  ready = false;

  async fetch(request) {
    const container = this.ctx.container;
    if (!container) return unavailable();
    if (!this.ready || !container.running || this.starting) {
      this.starting ??= this.start(container).finally(() => { this.starting = undefined; });
      try {
        await this.starting;
      } catch (error) {
        console.error('Bookee container start failed:', error instanceof Error ? error.message : error);
        return unavailable();
      }
    }

    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const origin = new Request(url, request);
    origin.headers.delete('host');
    origin.headers.delete('x-bookee-client-ip');
    const ip = request.headers.get('cf-connecting-ip');
    if (ip) origin.headers.set('x-bookee-client-ip', ip);
    try {
      return await container.getTcpPort(port).fetch(origin);
    } catch (error) {
      console.error('Bookee container proxy failed:', error instanceof Error ? error.message : error);
      this.ready = false;
      return unavailable();
    }
  }

  async start(container) {
    this.ready = false;
    if (!container.running) {
      const env = { NODE_ENV: 'production', HOST: '0.0.0.0', PORT: String(port), TRUST_CLOUDFLARE_CLIENT_IP: 'true' };
      for (const name of [...publicKeys, ...secretKeys]) {
        const value = this.env[name];
        if (typeof value === 'string' && value.length > 0) env[name] = value;
      }
      if (requiredKeys.some((name) => !env[name])) throw new Error('Required backend environment is incomplete');
      container.start({ image: container.images.base, instance: 'basic', enableInternet: true, env });
    }
    await container.setInactivityTimeout(15 * 60 * 1000);

    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const response = await container.getTcpPort(port).fetch('http://container/api/v1/health/live', {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) {
          this.ready = true;
          return;
        }
      } catch {
        // The port can be unavailable during cold starts.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('NestJS did not become ready');
  }
}

export default {
  fetch(request, env) {
    return env.BOOKEE_API.getByName('api').fetch(request);
  },
};
