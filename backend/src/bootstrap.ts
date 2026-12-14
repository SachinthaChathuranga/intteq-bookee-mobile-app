import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module.js';
import { ENVIRONMENT } from './config/environment.js';
import type { Environment } from './config/environment.js';
import { webSessionCookie } from './modules/web/web.guard.js';
import { SalonRealtimeLifecycle } from './modules/salon/realtime.lifecycle.js';

export async function createApi() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { abortOnError: false });
  const env = app.get<Environment>(ENVIRONMENT);
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');
  app.useBodyParser('json', { limit: '1mb' });
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  if (env.webOrigins.length > 0) {
    app.enableCors({
      origin: env.webOrigins,
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    });
  }
  app.use((_request: IncomingMessage, response: ServerResponse, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (env.nodeEnv === 'production') {
      response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  if (env.swaggerEnabled) {
    const options = new DocumentBuilder()
      .setTitle(`${env.appName} API`)
      .setDescription('Customer web and mobile APIs for accounts, salon teams, booking, live queues, cashier, payroll, reports and Super Admin operations')
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth(webSessionCookie, { type: 'apiKey', description: 'Issued by the customer web sign-in endpoint' }, webSessionCookie)
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, options));
  }
  app.get(SalonRealtimeLifecycle).attach();
  return { app, env };
}
