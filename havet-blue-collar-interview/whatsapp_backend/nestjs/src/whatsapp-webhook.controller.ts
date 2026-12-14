import { Controller, ForbiddenException, Get, HttpCode, Logger, Post, Query, Req } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { CandidateFlowService } from './candidate-flow.service';
import { redactWhatsAppSecrets, WhatsAppError } from './whatsapp.service';

@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  private readonly log = new Logger(WhatsAppWebhookController.name);

  constructor(private readonly flow: CandidateFlowService) {}

  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || process.env.META_WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (mode === 'subscribe' && token === verifyToken) return challenge;
    throw new ForbiddenException();
  }

  @Post()
  @HttpCode(200)
  async receive(@Req() req: any) {
    this.checkSignature(req);
    const entries = req.body?.entry || [];
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        for (const status of change.value?.statuses || []) {
          if (!['sent', 'delivered', 'failed'].includes(status.status)) continue;
          const messageId = status.id || 'unknown';
          const recipient = this.maskPhone(status.recipient_id);
          if (status.status === 'failed') {
            const errorCodes = Array.isArray(status.errors)
              ? status.errors.map((error: { code?: string | number }) => error.code).filter(Boolean).join(',')
              : '';
            const errorMessages = Array.isArray(status.errors)
              ? status.errors
                  .map((error: { message?: string; title?: string; error_data?: { details?: string } }) =>
                    error.message || error.title || error.error_data?.details,
                  )
                  .filter(Boolean)
                  .join('; ')
              : '';
            console.error('[WhatsApp webhook] message failed', {
              messageId,
              to: recipient,
              errorCode: errorCodes || 'unknown',
              message: redactWhatsAppSecrets(errorMessages || 'No error detail supplied'),
            });
          } else {
            this.log.log(`WhatsApp message ${status.status}: messageId=${messageId} to=${recipient}`);
          }
        }

        for (const m of change.value?.messages || []) {
          const msg =
            m.type === 'interactive'
              ? {
                  type: 'button',
                  buttonId:
                    this.quickReplyId(m.interactive?.button_reply?.id) ||
                    this.quickReplyId(m.interactive?.button_reply?.title),
                }
              : m.type === 'button'
              ? {
                  type: 'button',
                  buttonId:
                    this.quickReplyId(m.button?.payload) ||
                    this.quickReplyId(m.button?.text),
                }
              : m.type === 'text'
              ? {
                  type: this.quickReplyId(m.text?.body) ? 'button' : 'text',
                  buttonId: this.quickReplyId(m.text?.body),
                  text: m.text?.body,
                }
              : { type: m.type };
          console.log('[WhatsApp webhook] received', {
            type: m.type || 'unknown',
            buttonPayload: msg.buttonId || 'none',
            from: this.maskPhone(m.from),
          });
          try {
            await this.flow.handleIncoming(m.from, msg);
          } catch (error) {
            const errorCode = error instanceof WhatsAppError ? error.code : undefined;
            const errorMessage =
              error instanceof Error ? redactWhatsAppSecrets(error.message) : 'Unknown error';
            console.error('[WhatsApp webhook] message handling failed', {
              from: this.maskPhone(m.from),
              errorCode: errorCode ?? 'unknown',
              message: errorMessage,
            });
          }
        }
      }
    }
    return 'ok';
  }

  private quickReplyId(text?: string) {
    const normalized = text?.trim().toLowerCase();
    if (normalized === 'interested' || /^yes\b/.test(normalized || '')) return 'interested';
    if (
      normalized === 'not_now' ||
      /^no\b/.test(normalized || '') ||
      /^not (now|interested)\b/.test(normalized || '')
    ) {
      return 'not_now';
    }
    return undefined;
  }

  private maskPhone(phone: unknown) {
    const digits = String(phone ?? '').replace(/\D/g, '');
    return digits.length > 4 ? `***${digits.slice(-4)}` : '***';
  }

  private checkSignature(req: any) {
    const secret = process.env.WHATSAPP_APP_SECRET;
    if (!secret) {
      this.log.warn('WHATSAPP_APP_SECRET is unset; webhook signature validation is skipped');
      return;
    }
    if (!Buffer.isBuffer(req.rawBody)) {
      this.log.error('Raw request body is unavailable; cannot validate the WhatsApp webhook signature');
      throw new ForbiddenException('webhook raw body unavailable');
    }
    const sig = (req.headers['x-hub-signature-256'] as string) || '';
    const expected = 'sha256=' + createHmac('sha256', secret).update(req.rawBody).digest('hex');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      this.log.error('WhatsApp signature mismatch; check that WHATSAPP_APP_SECRET matches the Meta App Secret');
      throw new ForbiddenException('bad signature');
    }
  }
}
