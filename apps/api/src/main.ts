import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { webOrigin } from './config/origin';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const origin = webOrigin(config.get<string>('WEB_ORIGIN'));

  app.enableCors({
    origin,
    credentials: true
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true
    })
  );

  const redisIoAdapter = new RedisIoAdapter(app, config.get<string>('REDIS_URL', 'redis://localhost:6379'));
  await redisIoAdapter.connectToRedis();
  app.useWebSocketAdapter(redisIoAdapter);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Bike Auction API')
    .setDescription('REST and realtime contract for the motorcycle auction MVP.')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swaggerConfig));

  const port = parsePort(config.get<string>('API_PORT')) ?? parsePort(config.get<string>('PORT')) ?? 3000;
  await app.listen(port);
}

function parsePort(value?: string) {
  if (!value?.trim()) return undefined;
  const port = Number(value);
  return Number.isInteger(port) && port >= 0 && port < 65536 ? port : undefined;
}

bootstrap();
