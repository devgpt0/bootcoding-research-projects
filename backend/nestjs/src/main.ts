import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as path from 'path';
import * as dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../.env') });
async function bootstrap() { const app = await NestFactory.create(AppModule); app.enableCors({ origin: [/^http:\/\/(localhost|127\.0\.0\.1):3000$/], methods: ['GET','POST','OPTIONS'], allowedHeaders: ['Content-Type','Authorization'] }); await app.listen(Number(process.env.PORT || 8000), '127.0.0.1'); }
bootstrap();
