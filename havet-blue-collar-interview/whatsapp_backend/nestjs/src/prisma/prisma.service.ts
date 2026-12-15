import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client";
import { Pool } from "pg";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  constructor(config: ConfigService) {
    const connectionString = config.get<string>("DATABASE_URL");
    if (!connectionString?.trim()) {
      throw new Error("DATABASE_URL is not configured for Prisma PostgreSQL.");
    }

    const isLocal = /(?:localhost|127\.0\.0\.1)/i.test(connectionString);
    const sanitizedConnectionString = connectionString
      .replace(/([?&])sslmode=[^&]*/gi, '$1')
      .replace(/[?&]+$/, '')
      .replace(/\?&/, '?');
    const pool = new Pool({
      connectionString: sanitizedConnectionString,
      connectionTimeoutMillis: 5000,
      ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    const adapter = new PrismaPg(pool, { disposeExternalPool: true });
    super({ adapter });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
