type NodeEnvironment = 'development' | 'test' | 'production';
type SmsProvider = 'disabled' | 'notifylk';

function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name];
  if (!value?.trim()) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function choice<T extends string>(name: string, value: string, options: readonly T[]): T {
  const selected = options.find((option) => option === value);
  if (!selected) throw new Error(`${name} must be one of ${options.join(', ')}`);
  return selected;
}

function boolean(name: string, value: string) {
  return choice(name, value, ['true', 'false']) === 'true';
}

function port(name: string, value: string) {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${name} must be a valid port`);
  }
  return parsed;
}

function url(name: string, value: string, protocols: readonly string[]) {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (!protocols.includes(parsed.protocol) || !parsed.hostname) {
    throw new Error(`${name} has an unsupported URL scheme or is missing a host`);
  }
  return parsed;
}

function secret(env: NodeJS.ProcessEnv, name: string) {
  const value = required(env, name);
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error(`${name} must be 32 random bytes encoded as hex`);
  return Buffer.from(value, 'hex');
}

function audiences(value: string | undefined) {
  return [...new Set((value ?? '').split(',').map((item) => item.trim()).filter(Boolean))];
}

export function readEnvironment(env: NodeJS.ProcessEnv = process.env) {
  const nodeEnv = choice<NodeEnvironment>('NODE_ENV', env.NODE_ENV ?? 'development', ['development', 'test', 'production']);
  const databaseUrl = required(env, 'DATABASE_URL');
  url('DATABASE_URL', databaseUrl, ['postgres:', 'postgresql:']);
  const issuer = url('AUTH_ISSUER', required(env, 'AUTH_ISSUER'), ['http:', 'https:']);
  if (nodeEnv === 'production' && issuer.protocol !== 'https:') throw new Error('Production AUTH_ISSUER must use HTTPS');
  if (issuer.username || issuer.password || issuer.search || issuer.hash) throw new Error('Invalid AUTH_ISSUER');
  const tokenSecret = secret(env, 'AUTH_TOKEN_SECRET');
  const codeSecret = secret(env, 'AUTH_CODE_SECRET');
  if (tokenSecret.equals(codeSecret)) throw new Error('AUTH_TOKEN_SECRET and AUTH_CODE_SECRET must differ');

  const smsProvider = choice<SmsProvider>('SMS_PROVIDER', env.SMS_PROVIDER ?? 'disabled', ['disabled', 'notifylk']);
  const smtpUser = env.SMTP_USER?.trim();
  const smtpPassword = env.SMTP_PASSWORD;
  if (Boolean(smtpUser) !== Boolean(smtpPassword)) throw new Error('SMTP_USER and SMTP_PASSWORD must be configured together');

  return {
    nodeEnv,
    host: env.HOST ?? '127.0.0.1',
    port: port('PORT', env.PORT ?? '3000'),
    appName: required(env, 'APP_NAME').trim(),
    databaseUrl,
    auth: {
      issuer: issuer.href,
      tokenSecret,
      codeSecret,
      googleAudiences: audiences(env.GOOGLE_CLIENT_IDS),
      appleAudiences: audiences(env.APPLE_CLIENT_IDS),
    },
    swaggerEnabled: boolean('SWAGGER_ENABLED', env.SWAGGER_ENABLED ?? String(nodeEnv !== 'production')),
    trustCloudflareClientIp: boolean('TRUST_CLOUDFLARE_CLIENT_IP', env.TRUST_CLOUDFLARE_CLIENT_IP ?? 'false'),
    smtp: env.SMTP_HOST ? {
      host: env.SMTP_HOST,
      port: port('SMTP_PORT', env.SMTP_PORT ?? '587'),
      secure: boolean('SMTP_SECURE', env.SMTP_SECURE ?? 'false'),
      user: smtpUser,
      password: smtpPassword,
      from: required(env, 'EMAIL_FROM'),
    } : null,
    sms: smsProvider === 'notifylk' ? {
      userId: required(env, 'NOTIFY_LK_USER_ID'),
      apiKey: required(env, 'NOTIFY_LK_API_KEY'),
      senderId: required(env, 'NOTIFY_LK_SENDER_ID'),
    } : null,
  };
}

export type Environment = ReturnType<typeof readEnvironment>;
export const ENVIRONMENT = Symbol('Environment');
