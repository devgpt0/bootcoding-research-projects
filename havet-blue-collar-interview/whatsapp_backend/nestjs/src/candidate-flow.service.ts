import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import Database from 'better-sqlite3';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { WhatsAppError, WhatsAppService } from './whatsapp.service';
import { PrismaService } from './prisma/prisma.service';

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
  assessmentCode?: string;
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
  private readonly log = new Logger(CandidateFlowService.name);
  private db!: Database.Database;

  constructor(
    private readonly wa: WhatsAppService,
    private readonly prisma: PrismaService,
  ) {}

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
        created_at INTEGER NOT NULL,
        assessment_code TEXT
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
      ['assessment_code', 'TEXT'],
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
      ON candidate_flow_sessions(link_token_hash);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_candidate_flow_assessment_code
      ON candidate_flow_sessions(assessment_code)
      WHERE assessment_code IS NOT NULL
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

  private findByAssessmentCode(code: string) {
    if (!/^[A-Z0-9]{8}$/.test(code)) throw new NotFoundException('Assessment not found');
    const row = this.db.prepare(
      'SELECT phone FROM candidate_flow_sessions WHERE assessment_code = ?',
    ).get(code) as { phone: string } | undefined;
    const session = row ? this.findStoredPhone(row.phone) : undefined;
    if (!session) throw new NotFoundException('Assessment not found');
    return session;
  }

  private companyName() {
    return process.env.COMPANY_NAME?.trim() || 'Havet';
  }

  private displayRole(role: string) {
    if (/^picker\s*(?:&|and)\s*packer$/i.test(role.trim())) return 'Warehouse Associate';
    return role.trim();
  }

  private findStoredPhone(phone: string): CandidateSession | undefined {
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
          assessment_code: string | null;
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
      assessmentCode: row.assessment_code ?? undefined,
    };
  }

  private findLatestByPhone(rawPhone: string): CandidateSession | undefined {
    const phone = this.wa.normalizePhone(rawPhone);
    const row = this.db.prepare(`
      SELECT phone
      FROM candidate_flow_sessions
      WHERE phone = ? OR phone = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(phone, `+${phone}`) as { phone: string } | undefined;
    return row ? this.findStoredPhone(row.phone) : undefined;
  }

  private save(s: CandidateSession) {
    this.db.prepare(`
      INSERT INTO candidate_flow_sessions
        (phone, name, role, company, stage, otp_hash, otp_expires, otp_attempts,
         last_otp_at, current_q, answers_json, created_at, session_token_hash,
         link_token_hash, language, interested, consent_given, assessment_answers_json, score,
         assessment_code)
      VALUES
        (@phone, @name, @role, @company, @stage, @otpHash, @otpExpires, @otpAttempts,
         @lastOtpAt, @currentQ, @answers, @createdAt, @sessionTokenHash,
         @linkTokenHash, @language, @interested, @consentGiven, @assessmentAnswers, @score,
         @assessmentCode)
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
        score = excluded.score,
        assessment_code = excluded.assessment_code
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
      assessmentCode: s.assessmentCode ?? null,
    });
  }

  async start(name: string | undefined, rawPhone: string, company?: string, roleValue?: unknown) {
    const phone = this.wa.normalizePhone(rawPhone);
    if (phone.length < 11 || phone.length > 15) throw new BadRequestException('invalid phone number');
    if (typeof roleValue !== 'string' || !roleValue.trim()) {
      throw new BadRequestException('role is required');
    }
    const candidateRole = this.displayRole(roleValue);
    if (candidateRole.length > 120) throw new BadRequestException('role must be at most 120 characters');
    const candidateName = name?.trim() || 'Candidate';
    const candidateCompany = company?.trim() || this.companyName();

    const existing = this.findLatestByPhone(phone);
    if (existing && Date.now() - existing.lastOtpAt < RESEND_GAP_MS) {
      throw new BadRequestException('Please wait 30 seconds before requesting another OTP');
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const session: CandidateSession = {
      phone: existing?.phone ?? phone,
      name: candidateName,
      role: candidateRole,
      company: candidateCompany,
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
    const session = this.findLatestByPhone(phone);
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

    const inviteButtonTemplate = process.env.WHATSAPP_INVITE_BUTTON_TEMPLATE?.trim();
    const inviteTemplate = process.env.WHATSAPP_INVITE_TEMPLATE?.trim();

    const sessionToken = this.newSessionToken();
    let inviteMessageId = 'unknown';

    if (inviteButtonTemplate || inviteTemplate) {
      try {
        if (inviteButtonTemplate) {
          const result = await this.wa.sendInviteButtonTemplate(
            phone,
            session.name,
            session.company || this.companyName(),
            inviteButtonTemplate,
            process.env.WHATSAPP_INVITE_BUTTON_TEMPLATE_LANG?.trim() || 'en_US',
          );
          inviteMessageId = result?.messages?.[0]?.id || 'unknown';
        } else if (inviteTemplate) {
          const result = await this.wa.sendInviteTemplate(
            phone,
            session.name,
            inviteTemplate,
            process.env.WHATSAPP_INVITE_TEMPLATE_LANG?.trim() || 'en_US',
          );
          inviteMessageId = result?.messages?.[0]?.id || 'unknown';
        }

        console.log('[WhatsApp invite] send result', {
          phone: this.maskPhone(phone),
          messageId: inviteMessageId,
          accepted: true,
        });
      } catch (error) {
        const code = error instanceof WhatsAppError ? error.code : undefined;
        this.log.warn(
          `WhatsApp invitation template was not sent${code ? ` (Meta error ${code})` : ''}; continuing with direct interview verification.`,
        );
      }
    } else {
      this.log.warn('WhatsApp invitation template is not configured; continuing with direct interview verification.');
    }

    session.stage = 'INVITED';
    session.otpHash = undefined;
    session.otpExpires = undefined;
    session.sessionTokenHash = this.hashSessionToken(sessionToken);
    session.linkTokenHash = undefined;
    this.save(session);
    return { verified: true, stage: session.stage, session_token: sessionToken };
  }

  private frontendUrl(token: string) {
    const base = (
      process.env.FRONTEND_URL?.trim() ||
      process.env.ASSESSMENT_BASE_URL?.trim() ||
      'http://127.0.0.1:3001'
    ).replace(/\/+$/, '');
    return `${base}/?token=${encodeURIComponent(token)}`;
  }

  private maskPhone(phone: string) {
    const digits = phone.replace(/\D/g, '');
    return digits.length > 4 ? `***${digits.slice(-4)}` : '***';
  }

  async handleIncoming(from: string, msg: { type: string; text?: string; buttonId?: string }) {
    const phone = this.wa.normalizePhone(from);
    console.log('[WhatsApp webhook] phone normalized', { phone: this.maskPhone(phone) });
    const session = this.findLatestByPhone(phone);
    if (!session) {
      console.log('[WhatsApp webhook] candidate flow not found', {
        phone: this.maskPhone(phone),
      });
      return;
    }
    const flowId = `${this.maskPhone(session.phone)}:${session.createdAt}`;
    console.log('[WhatsApp webhook] candidate flow found', {
      flowId,
      stage: session.stage,
    });
    const canSendAssessmentLink =
      session.stage === 'INVITED' || session.stage === 'LINK_SENT' || session.stage === 'QUESTIONS';
    if (!canSendAssessmentLink) {
      console.log('[WhatsApp webhook] candidate flow is not awaiting invite reply', {
        flowId,
        stage: session.stage,
      });
      return;
    }
    console.log('[WhatsApp webhook] handling reply', {
      flowId,
      type: msg.type,
      buttonId: msg.buttonId || 'none',
    });

    if (msg.type === 'text' && msg.text?.trim()) {
      return this.wa.sendButtons(
        from,
        `Hello ${session.name}, ${this.companyName()} has invited you to complete a skill verification as part of your job application. Please complete the verification to continue the evaluation process.`,
        [
          { id: 'interested', title: "Yes, I'm Interested" },
          { id: 'not_now', title: 'No, Not now' },
        ],
      );
    }

    if (msg.type !== 'button') return;
    if (msg.buttonId === 'not_now') {
      session.stage = 'DECLINED';
      session.interested = false;
      this.save(session);
      return this.wa.sendText(from, 'No problem. Thanks for letting us know. We wish you the best with your job search.');
    }
    if (msg.buttonId !== 'interested') return;

    const previousLinkTokenHash = session.linkTokenHash;
    const previousStage = session.stage;
    const previousInterested = session.interested;
    const sessionToken = this.newSessionToken();
    // If the candidate has already started the assessment, preserve that stage and
    // their saved answers. The newly issued token still resolves to the same session.
    if (session.stage === 'INVITED') session.stage = 'LINK_SENT';
    session.interested = true;
    session.linkTokenHash = this.hashSessionToken(sessionToken);
    this.save(session);

    const message = [
      'Great, thanks for confirming!',
      '',
      `Havet would like you to do a quick skill check for the ${this.displayRole(session.role)} role.`,
      '',
      'It takes about 5-10 minutes; just answer a few questions in your own words.',
      '',
      `Tap here to begin: ${this.frontendUrl(sessionToken)}`,
      '',
      'Thanks!',
    ].join('\n');

    try {
      console.log('[WhatsApp webhook] sending assessment link text', { flowId });
      const result = await this.wa.sendText(from, message);
      console.log('[WhatsApp webhook] assessment link send result', {
        flowId,
        messageId: result?.messages?.[0]?.id || 'unknown',
        accepted: true,
      });
      return result;
    } catch (error) {
      session.stage = previousStage;
      session.interested = previousInterested;
      session.linkTokenHash = previousLinkTokenHash;
      this.save(session);
      throw error;
    }
  }

  getAssessment(code: string) {
    const session = this.findByAssessmentCode(code);
    if (session.stage === 'DONE') throw new GoneException('Assessment has already been submitted');

    return {
      name: session.name,
      role: this.displayRole(session.role),
      company: session.company || this.companyName(),
      questions: QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options })),
      answers: session.answers,
      stage: session.stage,
    };
  }

  saveAssessmentAnswer(code: string, indexValue: unknown, answerValue: unknown) {
    const session = this.findByAssessmentCode(code);
    if (session.stage === 'DONE') throw new GoneException('Assessment has already been submitted');
    if (session.stage !== 'QUESTIONS') {
      throw new ConflictException('Assessment is not accepting answers in this stage');
    }
    if (
      typeof indexValue !== 'number' ||
      !Number.isInteger(indexValue) ||
      indexValue < 1 ||
      indexValue > QUESTIONS.length
    ) {
      throw new BadRequestException(`index must be a question number from 1 to ${QUESTIONS.length}`);
    }
    if (typeof answerValue !== 'string') throw new BadRequestException('answer must be text');
    const answer = answerValue.trim();
    if (!answer) throw new BadRequestException('answer cannot be empty');
    if (answer.length > 2000) throw new BadRequestException('answer must be at most 2000 characters');

    if (indexValue > session.answers.length + 1) {
      throw new ConflictException('Answer the questions in order');
    }

    const answerIndex = indexValue - 1;
    const savedAnswer = { question: QUESTIONS[answerIndex].prompt, answer };
    if (answerIndex < session.answers.length) {
      session.answers[answerIndex] = savedAnswer;
    } else {
      session.answers.push(savedAnswer);
    }
    session.currentQ = session.answers.length;
    this.save(session);
    return { savedCount: session.answers.length };
  }

  async submitAssessment(code: string) {
    const session = this.findByAssessmentCode(code);
    if (session.stage === 'DONE') throw new GoneException('Assessment has already been submitted');
    if (session.stage !== 'QUESTIONS') {
      throw new ConflictException('Assessment cannot be submitted in this stage');
    }
    if (session.answers.length !== QUESTIONS.length) {
      throw new BadRequestException(`Answer all ${QUESTIONS.length} questions before submitting`);
    }

    try {
      await this.wa.sendText(
        session.phone,
        `Thank you ${session.name}! Your responses have been submitted. The ${this.companyName()} team will get back to you soon.`,
      );
    } catch {
      throw new BadGatewayException('Assessment could not be submitted because the WhatsApp thank-you message failed');
    }

    session.stage = 'DONE';
    this.save(session);
    return { stage: session.stage, savedCount: session.answers.length };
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
    const session = row ? this.findStoredPhone(row.phone) : undefined;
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
        title: this.displayRole(session.role),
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
    const session = this.findLatestByPhone(rawPhone);
    if (!session) throw new NotFoundException('Candidate not found');
    const {
      otpHash,
      otpExpires,
      sessionTokenHash,
      linkTokenHash,
      assessmentCode,
      ...safe
    } = session;
    return {
      ...safe,
      role: this.displayRole(session.role),
      totalQuestions: QUESTIONS.length,
      candidate_name: session.name,
      consent_given: session.consentGiven,
    };
  }

  list() {
    const rows = this.db.prepare('SELECT phone FROM candidate_flow_sessions ORDER BY created_at').all() as Array<{ phone: string }>;
    return rows.map(({ phone }) => {
      const session = this.findStoredPhone(phone)!;
      const { otpHash, otpExpires, sessionTokenHash, linkTokenHash, assessmentCode, ...safe } = session;
      return { ...safe, role: this.displayRole(session.role) };
    });
  }

  async saveProfile(genderValue: unknown, ageRangeValue: unknown, locationValue: unknown, authorization?: string) {
    const session = this.findByToken(this.bearerToken(authorization));
    const gender = typeof genderValue === 'string' ? genderValue : '';
    const ageRange = typeof ageRangeValue === 'string' ? ageRangeValue : '';
    const locationPreference = typeof locationValue === 'string' ? locationValue.trim() : '';

    if (!['male', 'female', 'other'].includes(gender)) {
      throw new BadRequestException('Invalid gender');
    }
    if (!['19-25', '26-35', '36-45'].includes(ageRange)) {
      throw new BadRequestException('Invalid age range');
    }
    if (!locationPreference || locationPreference.length > 160) {
      throw new BadRequestException('Invalid location preference');
    }

    const normalizedPhone = session.phone;
    const user = await this.prisma.user.upsert({
      where: { phone: normalizedPhone },
      update: { gender, ageRange, locationPreference, fullName: session.name || undefined },
      create: { phone: normalizedPhone, fullName: session.name || undefined, gender, ageRange, locationPreference },
    });

    return { saved: true, profile: { gender: user.gender, ageRange: user.ageRange, locationPreference: user.locationPreference } };
  }
}
