import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

const configuredOrigins = [
  process.env.FRONTEND_URL,
  ...(process.env.CORS_ORIGINS || '').split(','),
]
  .map((value) => value?.trim())
  .filter((value): value is string => Boolean(value))
  .map((value) => {
    try {
      return new URL(value).origin;
    } catch {
      return value.replace(/\/+$/, '');
    }
  });

const localOrigins = [
  /^http:\/\/(localhost|127\.0\.0\.1):3010$/,
  /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}:3010$/,
];

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors({
    origin: (origin, callback) => {
      callback(
        null,
        !origin ||
          configuredOrigins.includes(origin) ||
          localOrigins.some((pattern) => pattern.test(origin)),
      );
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  await app.listen(Number(process.env.PORT || 8000));
}
bootstrap();
