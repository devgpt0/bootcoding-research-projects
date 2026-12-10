import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { access, mkdir, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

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
  async submitApplication(
    rawApplication: unknown,
    files: UploadedAudioFile[],
  ): Promise<{ ok: true }> {
    let body: { id?: unknown; lang?: unknown; consentAt?: unknown; answers?: Record<string, any> } | null;
    try {
      body = JSON.parse(String(rawApplication));
    } catch {
      throw new BadRequestException({ error: 'bad_request' });
    }

    const { id, lang, consentAt, answers } = body ?? {};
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
      lang,
      speechLocale: LANGUAGE_TAGS[lang],
      assistantVoice: 'Kore',
      consentAt: new Date(Math.min(Math.max(consentAt, 0), Date.now())).toISOString(),
      receivedAt: new Date().toISOString(),
      answers,
      voiceFiles: voices.map((v) => `voice-${v.questionId}.${v.ext}`),
    };

    try {
      const dir = path.join(process.cwd(), 'data', 'applications', id);
      const file = path.join(dir, 'application.json');

      const exists = await access(file).then(() => true, () => false);
      if (exists) return { ok: true };

      await mkdir(dir, { recursive: true });
      for (const voice of voices) {
        await writeFile(path.join(dir, `voice-${voice.questionId}.${voice.ext}`), voice.bytes);
      }
      await writeFile(file, JSON.stringify(record, null, 2), { flag: 'wx' }).catch((e) => {
        if (e.code !== 'EEXIST') throw e;
      });
    } catch (e) {
      console.error('Could not save application', id, e);
      throw new InternalServerErrorException({ error: 'not_saved' });
    }

    return { ok: true };
  }
}

