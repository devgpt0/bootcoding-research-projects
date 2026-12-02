import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import Database from 'better-sqlite3';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { WhatsAppService } from './whatsapp.service';

type Stage = 'OTP_SENT' | 'INVITED' | 'LINK_SENT' | 'QUESTIONS' | 'ASSESSMENT' | 'DONE' | 'DECLINED';
type Language = 'en' | 'hi';

interface AssessmentQuestion {
  id: number;
  prompt: string;
  options: string[];
  correctAnswer: number;
}

export interface CandidateSession {
  phone: string;
  name: string;
  role: string;
  company: string;
  stage: Stage;
  otpHash?: string;
  otpExpires?: number;
  otpAttempts: number;
  lastOtpAt: number;
  currentQ: number;
  answers: { question: string; answer: string }[];
  createdAt: number;
  sessionTokenHash?: string;
  linkTokenHash?: string;
  language: Language | null;
  interested: boolean | null;
  consentGiven: boolean;
  assessmentAnswers: number[];
  score: number | null;
}

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_GAP_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

export const QUESTIONS: AssessmentQuestion[] = [
  {
    id: 1,
    prompt: 'You need to pack 24 items into boxes that hold 6 items each. How many boxes do you need?',
    options: ['3', '4', '5', '6'],
    correctAnswer: 1,
  },
  {
    id: 2,
    prompt: 'A label says "Handle with care". What should you do with the package?',
    options: ['Drop it in the bin', 'Handle it gently', 'Open it', 'Stack heavy items on it'],
    correctAnswer: 1,
  },
  {
    id: 3,
    prompt: 'The item count does not match the order sheet. What is the best next step?',
    options: ['Ignore the difference', 'Record it and tell the supervisor', 'Change the sheet yourself', 'Send the order anyway'],
    correctAnswer: 1,
  },
  {
    id: 4,
    prompt: 'You have 15 minutes to pack 30 items. At an even pace, how many items should you pack every 5 minutes?',
    options: ['5', '10', '15', '20'],
    correctAnswer: 1,
  },
  {
    id: 5,
    prompt: 'A coworker is lifting a heavy box with an unsafe posture. What should you do?',
    options: ['Say nothing', 'Ask them to lift safely and get help if needed', 'Pull the box quickly', 'Leave it in the walkway'],
    correctAnswer: 1,
  },
];

@Injectable()
export class CandidateFlowService implements OnModuleInit, OnModuleDestroy {
  private db!: Database.Database;

  constructor(private readonly wa: WhatsAppService) {}

  onModuleInit() {
    const file = path.resolve(process.env.DATABASE_PATH || path.resolve(process.cwd(), 'candidates-nest.db'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS candidate_flow_sessions (
        phone TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        company TEXT NOT NULL,
        stage TEXT NOT NULL,
        otp_hash TEXT,
        otp_expires INTEGER,
        otp_attempts INTEGER NOT NULL,
        last_otp_at INTEGER NOT NULL,
        current_q INTEGER NOT NULL,
        answers_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);

    const columns = this.db.pragma('table_info(candidate_flow_sessions)') as Array<{ name: string }>;
    const existingColumns = new Set(columns.map((column) => column.name));
    const newColumns: Array<[string, string]> = [
      ['session_token_hash', 'TEXT'],
      ['link_token_hash', 'TEXT'],
      ['language', 'TEXT'],
      ['interested', 'INTEGER'],
      ['consent_given', 'INTEGER NOT NULL DEFAULT 0'],
      ["assessment_answers_json", "TEXT NOT NULL DEFAULT '[]'"],
      ['score', 'INTEGER'],
    ];
    for (const [name, definition] of newColumns) {
      if (!existingColumns.has(name)) {
        this.db.exec(`ALTER TABLE candidate_flow_sessions ADD COLUMN ${name} ${definition}`);
      }
    }
    this.db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_candidate_flow_session_token
      ON candidate_flow_sessions(session_token_hash);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_candidate_flow_link_token
      ON candidate_flow_sessions(link_token_hash)
    `);
  }

  onModuleDestroy() {
    this.db?.close();
  }

  private hashOtp(code: string) {
    const secret = process.env.OTP_SECRET || process.env.OTP_HASH_SECRET;
    if (!secret) throw new InternalServerErrorException('OTP_SECRET is not configured');
    return createHmac('sha256', secret).update(code).digest('hex');
  }

  private hashSessionToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private newSessionToken() {
    return randomBytes(32).toString('base64url');
  }

  private find(phone: string): CandidateSession | undefined {
    const row = this.db.prepare('SELECT * FROM candidate_flow_sessions WHERE phone = ?').get(phone) as
      | {
          phone: string;
          name: string;
          role: string;
          company: string;
          stage: Stage;
          otp_hash: string | null;
          otp_expires: number | null;
          otp_attempts: number;
          last_otp_at: number;
          current_q: number;
          answers_json: string;
          created_at: number;
          session_token_hash: string | null;
          link_token_hash: string | null;
          language: Language | null;
          interested: number | null;
          consent_given: number;
          assessment_answers_json: string;
          score: number | null;
        }
      | undefined;
    if (!row) return undefined;
    return {
      phone: row.phone,
      name: row.name,
      role: row.role,
      company: row.company,
      stage: row.stage,
      otpHash: row.otp_hash ?? undefined,
      otpExpires: row.otp_expires ?? undefined,
      otpAttempts: row.otp_attempts,
      lastOtpAt: row.last_otp_at,
      currentQ: row.current_q,
      answers: JSON.parse(row.answers_json),
      createdAt: row.created_at,
      sessionTokenHash: row.session_token_hash ?? undefined,
      linkTokenHash: row.link_token_hash ?? undefined,
      language: row.language ?? null,
      interested: row.interested === null ? null : Boolean(row.interested),
      consentGiven: Boolean(row.consent_given),
      assessmentAnswers: JSON.parse(row.assessment_answers_json),
      score: row.score ?? null,
    };
  }

  private save(s: CandidateSession) {
    this.db.prepare(`
      INSERT INTO candidate_flow_sessions
        (phone, name, role, company, stage, otp_hash, otp_expires, otp_attempts,
         last_otp_at, current_q, answers_json, created_at, session_token_hash,
         link_token_hash, language, interested, consent_given, assessment_answers_json, score)
      VALUES
        (@phone, @name, @role, @company, @stage, @otpHash, @otpExpires, @otpAttempts,
         @lastOtpAt, @currentQ, @answers, @createdAt, @sessionTokenHash,
         @linkTokenHash, @language, @interested, @consentGiven, @assessmentAnswers, @score)
      ON CONFLICT(phone) DO UPDATE SET
        name = excluded.name,
        role = excluded.role,
        company = excluded.company,
        stage = excluded.stage,
        otp_hash = excluded.otp_hash,
        otp_expires = excluded.otp_expires,
        otp_attempts = excluded.otp_attempts,
        last_otp_at = excluded.last_otp_at,
        current_q = excluded.current_q,
        answers_json = excluded.answers_json,
        created_at = excluded.created_at,
        session_token_hash = excluded.session_token_hash,
        link_token_hash = excluded.link_token_hash,
        language = excluded.language,
        interested = excluded.interested,
        consent_given = excluded.consent_given,
        assessment_answers_json = excluded.assessment_answers_json,
        score = excluded.score
    `).run({
      phone: s.phone,
      name: s.name,
      role: s.role,
      company: s.company,
      stage: s.stage,
      otpHash: s.otpHash ?? null,
      otpExpires: s.otpExpires ?? null,
      otpAttempts: s.otpAttempts,
      lastOtpAt: s.lastOtpAt,
      currentQ: s.currentQ,
      answers: JSON.stringify(s.answers),
      createdAt: s.createdAt,
      sessionTokenHash: s.sessionTokenHash ?? null,
      linkTokenHash: s.linkTokenHash ?? null,
      language: s.language,
      interested: s.interested === null ? null : Number(s.interested),
      consentGiven: Number(s.consentGiven),
      assessmentAnswers: JSON.stringify(s.assessmentAnswers),
      score: s.score,
    });
  }

  async start(name: string, rawPhone: string, role = 'Picker & Packer', company = 'Record') {
    const phone = this.wa.normalizePhone(rawPhone);
    if (!name?.trim()) throw new BadRequestException('name is required');
    if (phone.length < 11 || phone.length > 15) throw new BadRequestException('invalid phone number');

    const existing = this.find(phone);
    if (existing && Date.now() - existing.lastOtpAt < RESEND_GAP_MS) {
      throw new BadRequestException('Please wait 30 seconds before requesting another OTP');
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const session: CandidateSession = {
      phone,
      name: name.trim(),
      role,
      company,
      stage: 'OTP_SENT',
      otpHash: this.hashOtp(code),
      otpExpires: Date.now() + OTP_TTL_MS,
      otpAttempts: 0,
      lastOtpAt: Date.now(),
      currentQ: 0,
      answers: [],
      createdAt: Date.now(),
      language: null,
      interested: null,
      consentGiven: false,
      assessmentAnswers: [],
      score: null,
    };
    try {
      await this.wa.sendOtp(phone, code);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new BadGatewayException('WhatsApp error: ' + detail);
    }
    this.save(session);
    return { phone, message: 'OTP sent on WhatsApp', expiresInSeconds: OTP_TTL_MS / 1000 };
  }

  async verify(rawPhone: string, otp: string) {
    const phone = this.wa.normalizePhone(rawPhone);
    const session = this.find(phone);
    if (!session || session.stage !== 'OTP_SENT') throw new NotFoundException('No pending OTP for this number');
    if (Date.now() >= (session.otpExpires || 0)) throw new BadRequestException('This code has expired');
    if (session.otpAttempts >= MAX_ATTEMPTS) throw new BadRequestException('Too many attempts. Request a new OTP');

    session.otpAttempts++;
    const code = String(otp ?? '').trim();
    const suppliedHash = Buffer.from(this.hashOtp(code), 'hex');
    const storedHash = Buffer.from(session.otpHash || '', 'hex');
    if (!/^\d{6}$/.test(code) || storedHash.length !== suppliedHash.length || !timingSafeEqual(suppliedHash, storedHash)) {
      this.save(session);
      throw new BadRequestException(`Invalid code. ${MAX_ATTEMPTS - session.otpAttempts} attempts left`);
    }

    const sessionToken = this.newSessionToken();
    session.stage = 'INVITED';
    session.otpHash = undefined;
    session.otpExpires = undefined;
    session.sessionTokenHash = this.hashSessionToken(sessionToken);
    session.linkTokenHash = undefined;
    this.save(session);

    try {
      const inviteTemplate = process.env.WHATSAPP_INVITE_TEMPLATE?.trim();
      if (inviteTemplate) {
        await this.wa.sendInviteTemplate(
          phone,
          session.name,
          inviteTemplate,
          process.env.WHATSAPP_INVITE_TEMPLATE_LANG?.trim() || 'en_US',
        );
      } else {
        await this.wa.sendButtons(
          phone,
          `Hello ${session.name}, ${session.company} has invited you to complete a skill verification as part of your job application.`,
          [
            { id: 'interested', title: "Yes, I'm Interested" },
            { id: 'not_now', title: 'No, Not now' },
          ],
        );
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new BadGatewayException('WhatsApp error: ' + detail);
    }
    return { verified: true, stage: session.stage, session_token: sessionToken };
  }

  private frontendUrl(token: string) {
    const base = (process.env.FRONTEND_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    return `${base}/?token=${encodeURIComponent(token)}`;
  }

  private async sendAssessmentLink(session: CandidateSession, to: string, token: string) {
    const url = this.frontendUrl(token);
    const questions = QUESTIONS.map((question, index) => {
      const options = question.options
        .map((option, optionIndex) => `${String.fromCharCode(65 + optionIndex)}. ${option}`)
        .join('\n');
      return `${index + 1}. ${question.prompt}\n${options}`;
    }).join('\n\n');
    const message = [
      'Great, thanks for confirming!',
      '',
      `${session.company} would like you to do a quick skill check for the ${session.role} role.`,
      '',
      'It takes about 5-10 minutes; choose the best option for each question.',
      '',
      'Here are the assessment questions:',
      '',
      questions,
      '',
      `Tap here to begin: ${url}`,
      '',
      'Thanks!',
    ].join('\n');
    return this.wa.sendText(to, message);
  }

  async handleIncoming(from: string, msg: { type: string; text?: string; buttonId?: string }) {
    const session = this.find(this.wa.normalizePhone(from));
    if (!session || session.stage !== 'INVITED') return;

    const reply = (msg.type === 'button' ? msg.buttonId : msg.text)?.trim().toLowerCase();
    if (reply === 'not_now' || reply === 'no' || reply === 'no, not now') {
      session.stage = 'DECLINED';
      session.interested = false;
      this.save(session);
      return this.wa.sendText(from, 'No problem. You can complete the verification whenever you are ready. Thanks!');
    }
    if (reply !== 'interested' && reply !== 'yes' && reply !== "yes, i'm interested") return;

    const linkToken = this.newSessionToken();
    session.stage = 'LINK_SENT';
    session.interested = true;
    session.linkTokenHash = this.hashSessionToken(linkToken);
    this.save(session);
    try {
      await this.sendAssessmentLink(session, from, linkToken);
    } catch (error) {
      session.stage = 'INVITED';
      session.interested = null;
      session.linkTokenHash = undefined;
      this.save(session);
      throw error;
    }
  }

  private bearerToken(authorization?: string) {
    if (!authorization?.toLowerCase().startsWith('bearer ')) {
      throw new UnauthorizedException('Candidate session token required');
    }
    const token = authorization.slice(7).trim();
    if (!token) throw new UnauthorizedException('Candidate session token required');
    return token;
  }

  private findByToken(token: string) {
    const tokenHash = this.hashSessionToken(token);
    const row = this.db.prepare(`
      SELECT phone FROM candidate_flow_sessions
      WHERE session_token_hash = ? OR link_token_hash = ?
    `).get(tokenHash, tokenHash) as { phone: string } | undefined;
    const session = row ? this.find(row.phone) : undefined;
    if (!session) throw new UnauthorizedException('Invalid candidate session token');
    return session;
  }

  private frontendSession(session: CandidateSession) {
    let status: string;
    switch (session.stage) {
      case 'OTP_SENT':
        status = 'otp_pending';
        break;
      case 'INVITED':
        status = session.language ? 'language_selected' : 'language_pending';
        break;
      case 'LINK_SENT':
        status = 'permissions_pending';
        break;
      case 'ASSESSMENT':
      case 'QUESTIONS':
        status = 'assessment_in_progress';
        break;
      case 'DONE':
        status = 'completed';
        break;
      case 'DECLINED':
        status = 'declined';
        break;
    }
    return {
      status,
      language: session.language,
      interested: session.interested,
      consent_given: session.consentGiven,
      candidate_name: session.name,
      score: session.score,
      role: {
        title: session.role,
        location: 'Coimbatore, Tamil Nadu',
        salary: 'INR 20,000 - 25,000 / month',
        shift: 'Day shift',
      },
    };
  }

  session(rawPhone?: string, authorization?: string) {
    if (authorization) return this.frontendSession(this.findByToken(this.bearerToken(authorization)));
    if (!rawPhone) throw new BadRequestException('phone or bearer authorization is required');
    return this.status(rawPhone);
  }

  language(value: unknown, authorization?: string) {
    const session = this.findByToken(this.bearerToken(authorization));
    if (value !== 'en' && value !== 'hi') throw new BadRequestException('Choose English or Hindi');
    if (session.stage !== 'INVITED') throw new ConflictException('Language selection is not available in this stage');
    session.language = value;
    this.save(session);
    return { status: 'language_selected', language: value };
  }

  interest(value: unknown, authorization?: string) {
    const session = this.findByToken(this.bearerToken(authorization));
    if (typeof value !== 'boolean') throw new BadRequestException('interested must be true or false');
    if (session.stage !== 'INVITED' && session.stage !== 'LINK_SENT') {
      throw new ConflictException('Interest cannot be changed in this stage');
    }
    session.interested = value;
    if (!value) {
      session.stage = 'DECLINED';
      this.save(session);
      return { status: 'declined', message: 'Thanks for letting us know.' };
    }

    session.stage = 'LINK_SENT';
    this.save(session);
    const token = this.bearerToken(authorization);
    return {
      status: 'permissions_pending',
      assessment_url: this.frontendUrl(token),
      whatsapp_sent: false,
      message: 'Assessment link is ready.',
    };
  }

  consent(accepted: unknown, authorization?: string) {
    const session = this.findByToken(this.bearerToken(authorization));
    if (session.stage !== 'LINK_SENT' && session.stage !== 'ASSESSMENT') {
      throw new ConflictException('Assessment is not ready for permissions');
    }
    if (accepted !== true) throw new BadRequestException('Accept permissions to continue');
    session.consentGiven = true;
    session.stage = 'ASSESSMENT';
    this.save(session);
    return { status: 'assessment_pending' };
  }

  questions(authorization?: string) {
    if (!authorization) {
      return { questions: QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options })) };
    }
    const session = this.findByToken(this.bearerToken(authorization));
    if (!session.consentGiven || (session.stage !== 'ASSESSMENT' && session.stage !== 'QUESTIONS')) {
      throw new ForbiddenException('Complete permissions first');
    }
    session.stage = 'ASSESSMENT';
    this.save(session);
    return { questions: QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options })) };
  }

  submit(answersValue: unknown, authorization?: string) {
    const session = this.findByToken(this.bearerToken(authorization));
    if (session.stage !== 'ASSESSMENT') throw new ConflictException('Start the assessment first');
    if (
      !Array.isArray(answersValue) ||
      answersValue.length !== QUESTIONS.length ||
      !answersValue.every((answer): answer is number => typeof answer === 'number' && Number.isInteger(answer) && answer >= 0 && answer < 4)
    ) {
      throw new BadRequestException(`Submit one valid option for each of the ${QUESTIONS.length} questions`);
    }

    const answers = answersValue as number[];
    const score = answers.reduce((total, answer, index) => total + Number(answer === QUESTIONS[index].correctAnswer), 0);
    session.assessmentAnswers = answers;
    session.score = score;
    session.stage = 'DONE';
    this.save(session);
    return { status: 'completed', score, total: QUESTIONS.length, message: 'Assessment submitted. Thank you.' };
  }

  status(rawPhone: string) {
    const session = this.find(this.wa.normalizePhone(rawPhone));
    if (!session) throw new NotFoundException('Candidate not found');
    const {
      otpHash,
      otpExpires,
      sessionTokenHash,
      linkTokenHash,
      ...safe
    } = session;
    return {
      ...safe,
      totalQuestions: QUESTIONS.length,
      candidate_name: session.name,
      consent_given: session.consentGiven,
    };
  }

  list() {
    const rows = this.db.prepare('SELECT phone FROM candidate_flow_sessions ORDER BY created_at').all() as Array<{ phone: string }>;
    return rows.map(({ phone }) => {
      const session = this.find(phone)!;
      const { otpHash, otpExpires, sessionTokenHash, linkTokenHash, ...safe } = session;
      return safe;
    });
  }
}
