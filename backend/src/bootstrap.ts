import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module.js';
import { ENVIRONMENT } from './config/environment.js';
import type { Environment } from './config/environment.js';

export async function createApi() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  const env = app.get<Environment>(ENVIRONMENT);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.use((_request: IncomingMessage, response: ServerResponse, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  if (env.swaggerEnabled) {
    const options = new DocumentBuilder()
      .setTitle(`${env.appName} API`)
      .setDescription('Foundation endpoints for authentication and branch workspaces')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, options));
  }
  return { app, env };
}
