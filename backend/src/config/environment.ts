type NodeEnvironment = 'development' | 'test' | 'production';
type SmsProvider = 'disabled' | 'notifylk';
type MediaStorageProvider = 'database' | 'azure';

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

function poolSize(name: string, value: string) {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(parsed) || parsed < 2 || parsed > 100) {
    throw new Error(`${name} must be an integer between 2 and 100`);
  }
  return parsed;
}

function parseAzureConnectionString(raw: string) {
  const map = new Map<string, string>();
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    map.set(trimmed.slice(0, eq).trim().toLowerCase(), trimmed.slice(eq + 1).trim());
  }
  return {
    protocol: map.get('defaultendpointsprotocol'),
    accountName: map.get('accountname'),
    accountKey: map.get('accountkey'),
    endpointSuffix: map.get('endpointsuffix'),
    blobEndpoint: map.get('blobendpoint'),
  };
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
  const mediaStorage = choice<MediaStorageProvider>('MEDIA_STORAGE', env.MEDIA_STORAGE ?? 'database', ['database', 'azure']);
  const smtpUser = env.SMTP_USER?.trim();
  const smtpPassword = env.SMTP_PASSWORD;
  if (Boolean(smtpUser) !== Boolean(smtpPassword)) throw new Error('SMTP_USER and SMTP_PASSWORD must be configured together');

  let azureBlob: {
    accountName: string;
    accountKey: string;
    container: string;
    endpoint: string;
    publicUrl: string | null;
  } | null = null;
  if (mediaStorage === 'azure') {
    const conn = env.AZURE_STORAGE_CONNECTION_STRING?.trim()
      ? parseAzureConnectionString(env.AZURE_STORAGE_CONNECTION_STRING.trim())
      : null;
    const accountName = (env.AZURE_STORAGE_ACCOUNT_NAME?.trim() || conn?.accountName || '').trim();
    const accountKey = (env.AZURE_STORAGE_ACCOUNT_KEY?.trim() || conn?.accountKey || '').trim();
    if (!accountName) throw new Error('Missing Azure storage account name (set AZURE_STORAGE_CONNECTION_STRING or AZURE_STORAGE_ACCOUNT_NAME)');
    if (!/^[a-z0-9]{3,24}$/.test(accountName)) throw new Error('AZURE_STORAGE_ACCOUNT_NAME must be 3-24 lowercase letters or digits');
    if (!accountKey) throw new Error('Missing Azure storage account key (set AZURE_STORAGE_CONNECTION_STRING or AZURE_STORAGE_ACCOUNT_KEY)');
    if (Buffer.from(accountKey, 'base64').length < 16) throw new Error('Invalid Azure storage account key');
    const container = required(env, 'AZURE_STORAGE_CONTAINER').trim();
    if (!/^[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9]$/.test(container)) {
      throw new Error('AZURE_STORAGE_CONTAINER must be 3-63 lowercase letters, digits, or single hyphens');
    }
    const rawBlobEndpoint = env.AZURE_STORAGE_BLOB_ENDPOINT?.trim() || conn?.blobEndpoint;
    const protocol = conn?.protocol?.toLowerCase() === 'http' && nodeEnv !== 'production' ? 'http' : 'https';
    const endpointSuffix = (env.AZURE_STORAGE_ENDPOINT_SUFFIX?.trim() || conn?.endpointSuffix || 'core.windows.net').trim();
    if (!/^[a-z0-9.-]+$/i.test(endpointSuffix)) throw new Error('Invalid AZURE_STORAGE_ENDPOINT_SUFFIX');
    const rawEndpoint = rawBlobEndpoint || `${protocol}://${accountName}.blob.${endpointSuffix}`;
    const parsedEndpoint = url('AZURE_STORAGE_BLOB_ENDPOINT', rawEndpoint, nodeEnv === 'production' ? ['https:'] : ['http:', 'https:']);
    if (parsedEndpoint.username || parsedEndpoint.password || parsedEndpoint.search || parsedEndpoint.hash) {
      throw new Error('Invalid AZURE_STORAGE_BLOB_ENDPOINT');
    }
    const endpoint = parsedEndpoint.href.replace(/\/+$/, '');
    const rawPublicUrl = env.AZURE_STORAGE_PUBLIC_URL?.trim();
    let publicUrl: string | null = null;
    if (rawPublicUrl) {
      const parsedPublic = url('AZURE_STORAGE_PUBLIC_URL', rawPublicUrl, nodeEnv === 'production' ? ['https:'] : ['http:', 'https:']);
      if (parsedPublic.username || parsedPublic.password || parsedPublic.search || parsedPublic.hash) {
        throw new Error('Invalid AZURE_STORAGE_PUBLIC_URL');
      }
      publicUrl = parsedPublic.href.replace(/\/+$/, '');
    }
    azureBlob = { accountName, accountKey, container, endpoint, publicUrl };
  }

  return {
    nodeEnv,
    host: env.HOST ?? '127.0.0.1',
    port: port('PORT', env.PORT ?? '3000'),
    appName: required(env, 'APP_NAME').trim(),
    databaseUrl,
    databasePoolMax: poolSize('DATABASE_POOL_MAX', env.DATABASE_POOL_MAX ?? '20'),
    auth: {
      issuer: issuer.href,
      tokenSecret,
      codeSecret,
      googleAudiences: audiences(env.GOOGLE_CLIENT_IDS),
      appleAudiences: audiences(env.APPLE_CLIENT_IDS),
    },
    swaggerEnabled: boolean('SWAGGER_ENABLED', env.SWAGGER_ENABLED ?? String(nodeEnv !== 'production')),
    trustCloudflareClientIp: boolean('TRUST_CLOUDFLARE_CLIENT_IP', env.TRUST_CLOUDFLARE_CLIENT_IP ?? 'false'),
    webOrigins: (env.WEB_ORIGINS ?? (nodeEnv === 'production' ? '' : 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173'))
      .split(',').map((origin) => origin.trim()).filter(Boolean).map((origin) => {
        const parsed = url('WEB_ORIGINS', origin, nodeEnv === 'production' ? ['https:'] : ['http:', 'https:']);
        if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
          throw new Error('WEB_ORIGINS must contain only origins');
        }
        return parsed.origin;
      }),
    smtp: env.SMTP_HOST ? {
      host: env.SMTP_HOST,
      port: port('SMTP_PORT', env.SMTP_PORT ?? '587'),
      secure: boolean('SMTP_SECURE', env.SMTP_SECURE ?? 'false'),
      user: smtpUser,
      password: smtpPassword,
      from: required(env, 'EMAIL_FROM'),
    } : null,
    push: { enabled: boolean('EXPO_PUSH_ENABLED', env.EXPO_PUSH_ENABLED ?? 'false'), accessToken: env.EXPO_PUSH_ACCESS_TOKEN?.trim() },
    sms: smsProvider === 'notifylk' ? {
      userId: required(env, 'NOTIFY_LK_USER_ID'),
      apiKey: required(env, 'NOTIFY_LK_API_KEY'),
      senderId: required(env, 'NOTIFY_LK_SENDER_ID'),
    } : null,
    media: {
      storage: mediaStorage,
      azure: azureBlob,
    },
  };
}

export type Environment = ReturnType<typeof readEnvironment>;
export const ENVIRONMENT = Symbol('Environment');
