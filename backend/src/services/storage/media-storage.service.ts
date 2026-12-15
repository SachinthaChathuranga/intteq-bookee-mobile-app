import { createHmac } from 'node:crypto';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';

const AZURE_API_VERSION = '2023-11-03';
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function encodeBlobPath(blobName: string) {
  return blobName.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

export interface SignedAzureBlobRequestInput {
  method: 'GET' | 'PUT' | 'DELETE';
  endpoint: string;
  accountName: string;
  accountKey: string;
  container: string;
  blobName: string;
  body?: Buffer;
  contentType?: string;
  cacheControl?: string;
  now?: Date;
}

export function signAzureBlobRequest(input: SignedAzureBlobRequestInput) {
  const now = input.now ?? new Date();
  const xMsDate = now.toUTCString();
  const encodedContainer = encodeURIComponent(input.container);
  const encodedBlob = encodeBlobPath(input.blobName);
  const baseEndpoint = input.endpoint.replace(/\/+$/, '');
  const url = `${baseEndpoint}/${encodedContainer}/${encodedBlob}`;
  const parsedUrl = new URL(url);

  const msHeaders: Record<string, string> = {
    'x-ms-date': xMsDate,
    'x-ms-version': AZURE_API_VERSION,
  };
  if (input.method === 'PUT') {
    msHeaders['x-ms-blob-type'] = 'BlockBlob';
    if (input.cacheControl) msHeaders['x-ms-blob-cache-control'] = input.cacheControl;
  }

  const canonicalizedHeaders = Object.entries(msHeaders)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v.trim().replace(/\s+/g, ' ')}\n`)
    .join('');

  const accountPrefix = `/${input.accountName}/`;
  const canonicalizedResource = parsedUrl.pathname.startsWith(accountPrefix)
    ? parsedUrl.pathname
    : `/${input.accountName}${parsedUrl.pathname}`;

  const contentLength = input.body && input.body.length > 0 ? String(input.body.length) : '';
  const contentType = input.method === 'PUT' && input.contentType ? input.contentType : '';

  const stringToSign = [
    input.method,
    '', // Content-Encoding
    '', // Content-Language
    contentLength,
    '', // Content-MD5
    contentType,
    '', // Date (x-ms-date is used instead)
    '', // If-Modified-Since
    '', // If-Match
    '', // If-None-Match
    '', // If-Unmodified-Since
    '', // Range
    `${canonicalizedHeaders}${canonicalizedResource}`,
  ].join('\n');

  const signature = createHmac('sha256', Buffer.from(input.accountKey, 'base64'))
    .update(stringToSign, 'utf8')
    .digest('base64');

  const headers: Record<string, string> = {
    ...msHeaders,
    Authorization: `SharedKey ${input.accountName}:${signature}`,
  };
  if (contentLength) headers['Content-Length'] = contentLength;
  if (contentType) headers['Content-Type'] = contentType;

  return { url, headers };
}

@Injectable()
export class MediaStorageService {
  private readonly logger = new Logger(MediaStorageService.name);

  constructor(@Inject(ENVIRONMENT) private readonly environment: Environment) {}

  get isExternal() {
    return this.environment.media.storage === 'azure' && this.environment.media.azure !== null;
  }

  buildKey(id: string, contentType: string) {
    const ext = EXTENSIONS[contentType] ?? 'bin';
    return `media/${id}.${ext}`;
  }

  publicUrlFor(storageKey: string) {
    const base = this.environment.media.azure?.publicUrl;
    if (!base) return null;
    return `${base}/${encodeBlobPath(storageKey)}`;
  }

  async putObject(storageKey: string, contentType: string, content: Buffer) {
    const azure = this.requireAzure();
    const { url, headers } = signAzureBlobRequest({
      method: 'PUT',
      endpoint: azure.endpoint,
      accountName: azure.accountName,
      accountKey: azure.accountKey,
      container: azure.container,
      blobName: storageKey,
      body: content,
      contentType,
      cacheControl: IMMUTABLE_CACHE_CONTROL,
    });
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers,
        body: new Uint8Array(content),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(`Azure Blob upload failed for ${storageKey}: ${error instanceof Error ? error.message : 'network error'}`);
      throw new ServiceUnavailableException('Media storage is unavailable');
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Azure Blob upload rejected (HTTP ${response.status}) for ${storageKey}: ${detail.slice(0, 200)}`);
      throw new ServiceUnavailableException('Media storage is unavailable');
    }
  }

  async getObject(storageKey: string): Promise<Buffer | null> {
    const azure = this.requireAzure();
    const { url, headers } = signAzureBlobRequest({
      method: 'GET',
      endpoint: azure.endpoint,
      accountName: azure.accountName,
      accountKey: azure.accountKey,
      container: azure.container,
      blobName: storageKey,
    });
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(`Azure Blob download failed for ${storageKey}: ${error instanceof Error ? error.message : 'network error'}`);
      throw new ServiceUnavailableException('Media storage is unavailable');
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      this.logger.error(`Azure Blob download rejected (HTTP ${response.status}) for ${storageKey}`);
      throw new ServiceUnavailableException('Media storage is unavailable');
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async deleteObject(storageKey: string) {
    const azure = this.requireAzure();
    const { url, headers } = signAzureBlobRequest({
      method: 'DELETE',
      endpoint: azure.endpoint,
      accountName: azure.accountName,
      accountKey: azure.accountKey,
      container: azure.container,
      blobName: storageKey,
    });
    const response = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok && response.status !== 404) {
      this.logger.warn(`Azure Blob delete returned HTTP ${response.status} for ${storageKey}`);
    }
  }

  async deleteObjectBestEffort(storageKey: string | null | undefined) {
    if (!storageKey || !this.environment.media.azure) return;
    try {
      await this.deleteObject(storageKey);
    } catch (error) {
      this.logger.warn(`Azure Blob cleanup skipped for ${storageKey}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private requireAzure() {
    const azure = this.environment.media.azure;
    if (!azure) throw new ServiceUnavailableException('Azure Blob Storage is not configured');
    return azure;
  }
}

