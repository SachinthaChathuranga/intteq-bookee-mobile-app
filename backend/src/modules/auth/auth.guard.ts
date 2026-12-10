import { createParamDecorator, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { Environment } from '../../config/environment.js';
import { SessionService } from './session.service.js';
import type { SignedInUser } from './session.service.js';

export type AuthRequest = IncomingMessage & { user: SignedInUser };

export function clientAddress(request: IncomingMessage, env: Environment) {
  const forwarded = request.headers['x-bookee-client-ip'];
  if (env.trustCloudflareClientIp && typeof forwarded === 'string' && isIP(forwarded)) return forwarded;
  return request.socket.remoteAddress ?? 'unknown';
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AuthRequest>().user,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    request.user = await this.sessions.authorize(request.headers.authorization);
    return true;
  }
}
