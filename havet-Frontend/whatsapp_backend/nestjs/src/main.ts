import { config } from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

const envPaths = [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '..', '.env')];
for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) config({ path: envPath });
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const frontendOrigin = process.env.FRONTEND_URL?.trim().replace(/\/+$/, '');
  app.enableCors({
    origin: [
      ...(frontendOrigin ? [frontendOrigin] : []),
      /^http:\/\/(localhost|127\.0\.0\.1):(3000|3001|3010)$/,
      /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}:(3000|3001|3010)$/,
      ],
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  await app.listen(Number(process.env.PORT || 8000));
}
bootstrap();
