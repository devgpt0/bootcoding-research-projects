import { Injectable, Logger } from '@nestjs/common';

export class WhatsAppError extends Error {
  constructor(public code: number | undefined, message: string) {
    super(message);
  }
}

export function redactWhatsAppSecrets(message: string) {
  let redacted = message;
  for (const token of [process.env.WHATSAPP_ACCESS_TOKEN, process.env.META_WHATSAPP_ACCESS_TOKEN]) {
    if (token) redacted = redacted.split(token).join('[redacted]');
  }
  return redacted;
}

@Injectable()
export class WhatsAppService {
  private readonly log = new Logger(WhatsAppService.name);

  private get url() {
    const v = process.env.WHATSAPP_API_VERSION || process.env.META_GRAPH_API_VERSION || 'v27.0';
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || process.env.META_WHATSAPP_PHONE_NUMBER_ID;
    return `https://graph.facebook.com/${v}/${phoneNumberId}/messages`;
  }

  normalizePhone(raw: string): string {
    let d = (raw || '').replace(/\D/g, '');
    if (d.length === 10) d = (process.env.DEFAULT_COUNTRY_CODE || '91') + d;
    return d;
  }

  private async post(body: Record<string, any>) {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN || process.env.META_WHATSAPP_ACCESS_TOKEN;
    if (!accessToken || !(process.env.WHATSAPP_PHONE_NUMBER_ID || process.env.META_WHATSAPP_PHONE_NUMBER_ID)) {
      const message = 'WhatsApp Cloud API credentials are not configured';
      console.log('[Meta WhatsApp] send error', {
        type: body.type,
        phone: this.maskPhone(body.to),
        errorCode: 'unknown',
        message,
      });
      throw new WhatsAppError(undefined, message);
    }
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log('[Meta WhatsApp] send error', {
        type: body.type,
        phone: this.maskPhone(body.to),
        errorCode: 'network',
        message: redactWhatsAppSecrets(message),
      });
      throw error;
    }
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code;
      const message = data?.error?.message || 'WhatsApp send failed';
      const safeMessage = redactWhatsAppSecrets(String(message));
      console.log('[Meta WhatsApp] send error', {
        type: body.type,
        phone: this.maskPhone(body.to),
        errorCode: code ?? 'unknown',
        message: safeMessage,
      });
      this.log.error(
        `WhatsApp send failed: messageId=unknown to=${this.maskPhone(body.to)} errorCode=${code ?? 'unknown'} message=${safeMessage}`,
      );
      throw new WhatsAppError(code, safeMessage);
    }
    const messages = Array.isArray(data?.messages) ? data.messages : [];
    console.log('[Meta WhatsApp] send success', {
      type: body.type,
      phone: this.maskPhone(body.to),
      messageId: messages[0]?.id || 'unknown',
    });
    if (messages.length === 0) {
      this.log.warn(`WhatsApp send response had no message id for ${this.maskPhone(body.to)}`);
    } else {
      for (const message of messages) {
        this.log.log(`WhatsApp send accepted: messageId=${message?.id || 'unknown'} to=${this.maskPhone(body.to)}`);
      }
    }
    return data;
  }

  private maskPhone(phone: unknown) {
    const digits = String(phone ?? '').replace(/\D/g, '');
    return digits.length > 4 ? `***${digits.slice(-4)}` : '***';
  }

  sendText(to: string, text: string) {
    return this.post({ to, type: 'text', text: { body: text, preview_url: false } });
  }

  sendButtons(to: string, body: string, buttons: { id: string; title: string }[]) {
    return this.post({
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })),
        },
      },
    });
  }

  private sendOtpTemplate(to: string, code: string, name: string) {
    return this.post({
      to,
      type: 'template',
      template: {
        name,
        language: { code: process.env.WHATSAPP_OTP_TEMPLATE_LANG || process.env.META_OTP_TEMPLATE_LANGUAGE || 'en_US' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    });
  }

  sendInviteTemplate(to: string, candidateName: string, name: string, language: string) {
    return this.post({
      to,
      type: 'template',
      template: {
        name,
        language: { code: language },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: candidateName },
              { type: 'text', text: 'just reply START to this message' },
            ],
          },
        ],
      },
    });
  }

  sendInviteButtonTemplate(
    to: string,
    candidateName: string,
    companyName: string,
    name: string,
    language: string,
  ) {
    return this.post({
      to,
      type: 'template',
      template: {
        name,
        language: { code: language },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: candidateName },
              { type: 'text', text: companyName },
            ],
          },
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: '0',
            parameters: [{ type: 'payload', payload: 'interested' }],
          },
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: '1',
            parameters: [{ type: 'payload', payload: 'not_now' }],
          },
        ],
      },
    });
  }

  async sendOtp(to: string, code: string) {
    const templateName = process.env.WHATSAPP_OTP_TEMPLATE?.trim() || process.env.META_OTP_TEMPLATE_NAME?.trim();
    if (templateName) {
      return this.sendOtpTemplate(to, code, templateName);
    }

    const text = `Your Havet verification code is *${code}*. It is valid for 5 minutes. Do not share it with anyone.`;
    return this.sendText(to, text);
  }
}
