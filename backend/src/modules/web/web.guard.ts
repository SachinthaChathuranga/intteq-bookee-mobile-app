import { applyDecorators, CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UseGuards } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import type { AuthRequest } from '../auth/auth.guard.js';
import { SessionService } from '../auth/session.service.js';

export const webSessionCookie = 'bookee_web';

@Injectable()
export class WebOriginGuard implements CanActivate {
  constructor(@Inject(ENVIRONMENT) private readonly env: Environment) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<IncomingMessage>();
    if (request.method === 'GET' || request.method === 'HEAD') return true;
    const origin = request.headers.origin;
    if (!origin || !this.env.webOrigins.includes(origin)) throw new ForbiddenException({ code: 'WEB_ORIGIN_FORBIDDEN' });
    return true;
  }
}

@Injectable()
export class WebSessionGuard implements CanActivate {
  constructor(private readonly session: SessionService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token = request.headers.cookie?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith(`${webSessionCookie}=`))?.slice(webSessionCookie.length + 1);
    request.user = await this.session.authorizeWeb(token);
    return true;
  }
}

export function RequireWebSession() {
  return applyDecorators(UseGuards(WebSessionGuard), ApiCookieAuth(webSessionCookie));
}

export function setSessionCookie(response: ServerResponse, env: Environment, token: string, maxAge?: number) {
  const secure = env.nodeEnv === 'production' ? '; Secure' : '';
  const age = maxAge === undefined ? '' : `; Max-Age=${maxAge}`;
  response.setHeader('Set-Cookie', `${webSessionCookie}=${token}; Path=/api/v1/web; HttpOnly; SameSite=Lax${secure}${age}`);
}

