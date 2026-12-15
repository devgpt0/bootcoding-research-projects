import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  PayloadTooLargeException,
} from '@nestjs/common';
import { access, mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_VOICE_BYTES = 8 * 1024 * 1024;
const AUDIO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
};
const LANGUAGE_TAGS: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

export interface UploadedAudioFile {
  fieldname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    const connectionString = config.get<string>('DATABASE_URL')?.trim();
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured for PostgreSQL application storage.');
    }

    const cleanConnectionString = new URL(connectionString);
    cleanConnectionString.searchParams.delete('sslmode');
    cleanConnectionString.searchParams.delete('uselibpqcompat');

    const isLocal = /(?:localhost|127\.0\.0\.1)/i.test(connectionString);
    this.pool = new Pool({
      connectionString: cleanConnectionString.toString(),
      connectionTimeoutMillis: 5000,
      ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
    });
  }

  async submitApplication(
    rawApplication: unknown,
    files: UploadedAudioFile[],
  ): Promise<{ ok: true }> {
    let body: {
      id?: unknown;
      lang?: unknown;
      consentAt?: unknown;
      role?: unknown;
      location?: unknown;
      answers?: Record<string, any>;
    } | null;
    try {
      body = JSON.parse(String(rawApplication));
    } catch {
      throw new BadRequestException({ error: 'bad_request' });
    }

    const { id, lang, consentAt, role, location, answers } = body ?? {};
    if (typeof id !== 'string' || !UUID.test(id)) {
      throw new BadRequestException({ error: 'bad_id' });
    }
    if (typeof consentAt !== 'number' || !Number.isFinite(consentAt)) {
      throw new BadRequestException({ error: 'no_consent' });
    }
    if (!answers || typeof answers !== 'object') {
      throw new BadRequestException({ error: 'no_answers' });
    }
    if (typeof lang !== 'string' || !LANGUAGE_TAGS[lang]) {
      throw new BadRequestException({ error: 'unsupported_language' });
    }

    const voices: { questionId: string; ext: string; bytes: Buffer }[] = [];
    for (const file of files) {
      if (!file.fieldname.startsWith('audio:')) continue;
      const questionId = file.fieldname.slice('audio:'.length);
      const mime = file.mimetype.split(';')[0].trim().toLowerCase();
      const ext = AUDIO_EXT[mime];
      if (!ext || file.size === 0) {
        throw new BadRequestException({ error: 'bad_audio' });
      }
      if (file.size > MAX_VOICE_BYTES) {
        throw new PayloadTooLargeException({ error: 'too_large' });
      }
      voices.push({ questionId, ext, bytes: file.buffer });
    }

    const record = {
      id,
      role: typeof role === 'string' && role.trim() ? role.trim() : 'Warehouse Associate',
      location: typeof location === 'string' && location.trim() ? location.trim() : null,
      lang,
      speechLocale: LANGUAGE_TAGS[lang],
      assistantVoice: 'Kore',
      consentAt: new Date(Math.min(Math.max(consentAt, 0), Date.now())).toISOString(),
      receivedAt: new Date().toISOString(),
      answers,
      voiceFiles: voices.map((v) => `voice-${v.questionId}.${v.ext}`),
    };

    try {
      const consentDate = new Date(Math.min(Math.max(consentAt, 0), Date.now()));
      const receivedAt = new Date();
      const normalizedAnswers = Object.entries(answers).map(([questionId, value]) => {
        const answer = value && typeof value === 'object' ? value : {};
        const at = typeof answer.at === 'number' && Number.isFinite(answer.at)
          ? answer.at
          : Date.now();
        const voice = voices.find((item) => item.questionId === questionId);

        return {
          questionId,
          answerText: typeof answer.text === 'string' ? answer.text.trim() || null : null,
          durationSeconds: typeof answer.duration === 'number' && Number.isFinite(answer.duration)
            ? Math.max(0, Math.floor(answer.duration))
            : null,
          audioUrl: voice ? `voice-${questionId}.${voice.ext}` : null,
          answeredAt: new Date(Math.min(Math.max(at, 0), Date.now())),
        };
      });

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');

        const upsertApplication = `
          INSERT INTO "applications"
            ("id", "role", "location", "language", "speech_locale", "consent_at", "received_at", "payload", "updated_at")
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT ("id") DO UPDATE
          SET "role" = EXCLUDED."role",
              "location" = EXCLUDED."location",
              "language" = EXCLUDED."language",
              "speech_locale" = EXCLUDED."speech_locale",
              "consent_at" = EXCLUDED."consent_at",
              "received_at" = EXCLUDED."received_at",
              "payload" = EXCLUDED."payload",
              "updated_at" = CURRENT_TIMESTAMP
        `;
        await client.query(upsertApplication, [
          id,
          record.role,
          record.location,
          lang,
          LANGUAGE_TAGS[lang],
          consentDate,
          receivedAt,
          JSON.stringify(record),
          receivedAt,
        ]);

        await client.query('DELETE FROM "application_answers" WHERE "application_id" = $1', [id]);
        if (normalizedAnswers.length > 0) {
          const insertAnswers = `
            INSERT INTO "application_answers"
              ("id", "application_id", "question_id", "answer_text", "duration_seconds", "audio_url", "answered_at")
            VALUES ($1, $2, $3, $4, $5, $6, $7)
          `;
          for (const answer of normalizedAnswers) {
            await client.query(insertAnswers, [
              randomUUID(),
              id,
              answer.questionId,
              answer.answerText,
              answer.durationSeconds,
              answer.audioUrl,
              answer.answeredAt,
            ]);
          }
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const dir = path.join(process.cwd(), 'data', 'applications', id);
      const file = path.join(dir, 'application.json');

      const exists = await access(file).then(() => true, () => false);
      if (!exists) {
        await mkdir(dir, { recursive: true });
        for (const voice of voices) {
          await writeFile(path.join(dir, `voice-${voice.questionId}.${voice.ext}`), voice.bytes);
        }
        await writeFile(file, JSON.stringify(record, null, 2), { flag: 'wx' }).catch((e) => {
          if (e.code !== 'EEXIST') throw e;
        });
      }
    } catch (e) {
      this.logger.error(`Could not save application ${id}`, e instanceof Error ? e.stack : String(e));
      throw new InternalServerErrorException({ error: 'not_saved' });
    }

    return { ok: true };
  }
}

