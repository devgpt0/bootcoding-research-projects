
import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  GoogleGenAI,
  Modality,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { PromptBuilderService } from './prompt-builder.service';

export const GEMINI_LIVE_CLIENT_FACTORY = 'GEMINI_LIVE_CLIENT_FACTORY';

export type GeminiLiveClientFactory = (
  apiKey: string,
) => Pick<GoogleGenAI, 'live'>;

export interface GeminiLiveEvents {
  onAudio(mimeType: string, base64: string): void;
  onTranscript(speaker: 'candidate' | 'agent', text: string): void;
  onState(state: 'speaking' | 'listening' | 'interrupted'): void;
  onClosed(): void;
  onError(message: string): void;
}

interface ActiveLiveSession {
  session: Session;
  events: GeminiLiveEvents;
  serverSessionId?: string;
}

@Injectable()
export class GeminiLiveService {
  private readonly logger = new Logger(GeminiLiveService.name);

  private readonly sessions = new Map<string, ActiveLiveSession>();

  private readonly pending = new Map<
    string,
    {
      cancelled: boolean;
      events: GeminiLiveEvents;
      abortController: AbortController;
    }
  >();

  constructor(
    private readonly config: ConfigService,
    private readonly prompts: PromptBuilderService,
    @Inject(GEMINI_LIVE_CLIENT_FACTORY)
    private readonly createClient: GeminiLiveClientFactory,
  ) {}

  get activeSessionCount(): number {
    return this.sessions.size;
  }

  async start(
    clientId: string,
    role: string,
    events: GeminiLiveEvents,
  ): Promise<string | undefined> {
    if (this.sessions.has(clientId) || this.pending.has(clientId)) {
      throw new Error(
        'A voice conversation is already active for this connection.',
      );
    }

    const apiKey = this.config.get<string>('ai.apiKey', '').trim();

    if (!apiKey || apiKey === 'your_actual_key_here') {
      throw new ServiceUnavailableException(
        'Gemini API key is missing. Set AI_API_KEY in the server .env file.',
      );
    }

    const model = this.config.get<string>(
      'ai.liveModel',
      'gemini-3.8-live',
    );

    const pending = {
      cancelled: false,
      events,
      abortController: new AbortController(),
    };

    this.pending.set(clientId, pending);

    let active: ActiveLiveSession | undefined;
    let closedBeforeSetup = false;

    try {
      const ai = this.createClient(apiKey);

      const session = await ai.live.connect({
        model,
        config: {
          abortSignal: pending.abortController.signal,
          systemInstruction: this.prompts.buildLive(role),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: 'Kore',
              },
            },
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) =>
            this.handleMessage(message, events),

          // Log the actual Gemini transport error for diagnosis.
          onerror: (error: unknown) => {
            const errorDetails =
              error instanceof Error
                ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
                : this.safeStringify(error);

            this.logger.error(
              `Gemini Live transport error for client ${clientId}: ${errorDetails}`,
            );

            events.onError(
              'The voice service encountered a connection error. Please restart the conversation.',
            );
          },

          onclose: () => {
            if (active && this.sessions.get(clientId) === active) {
              this.sessions.delete(clientId);

              if (!pending.cancelled) {
                events.onClosed();
              }
            } else {
              closedBeforeSetup = true;
            }
          },
        },
      });

      if (pending.cancelled || closedBeforeSetup) {
        session.close();

        throw new Error(
          pending.cancelled
            ? 'Voice conversation was stopped before it connected.'
            : 'Gemini Live closed before the session was ready.',
        );
      }

      active = {
        session,
        events,
        serverSessionId: session.setupComplete?.sessionId,
      };

      this.sessions.set(clientId, active);

      session.sendClientContent({
        turns: [
          {
            role: 'user',
            parts: [
              {
                text: "Begin the interview now. Briefly introduce yourself and ask the first availability question in the candidate's preferred language.",
              },
            ],
          },
        ],
        turnComplete: true,
      });

      return active.serverSessionId;
    } catch (error) {
      if (active && this.sessions.get(clientId) === active) {
        this.sessions.delete(clientId);
        active.session.close();
      }

      if (pending.cancelled) {
        throw new Error(
          'Voice conversation was stopped before it connected.',
        );
      }

      const errorDetails =
        error instanceof Error
          ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
          : this.safeStringify(error);

      this.logger.error(
        `Unable to start Gemini Live session for client ${clientId}: ${errorDetails}`,
      );

      throw new ServiceUnavailableException(
        'Could not start Gemini Live. Check the server-side API key and Live model configuration.',
      );
    } finally {
      if (this.pending.get(clientId) === pending) {
        this.pending.delete(clientId);
      }
    }
  }

  sendAudio(clientId: string, pcm16leBase64: string): void {
    const active = this.sessions.get(clientId);

    if (!active) {
      throw new Error(
        'Start a voice conversation before sending audio.',
      );
    }

    if (
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        pcm16leBase64,
      )
    ) {
      throw new Error(
        'Audio frame must be valid base64-encoded PCM.',
      );
    }

    const audio = Buffer.from(pcm16leBase64, 'base64');

    if (
      audio.length < 2 ||
      audio.length % 2 !== 0 ||
      audio.length > 64 * 1024
    ) {
      throw new Error(
        'Audio frame size is invalid. Send 16-bit mono PCM frames up to 64 KB.',
      );
    }

    try {
      active.session.sendRealtimeInput({
        audio: {
          data: audio.toString('base64'),
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } catch (error) {
      this.logger.error(
        `Could not forward audio for client ${clientId}: ${
          error instanceof Error ? error.message : this.safeStringify(error)
        }`,
      );

      throw new Error(
        'Could not forward audio to the voice service.',
      );
    }
  }

  stop(clientId: string): void {
    const pending = this.pending.get(clientId);

    if (pending) {
      pending.cancelled = true;
      pending.abortController.abort();
      return;
    }

    const active = this.sessions.get(clientId);

    if (!active) return;

    this.sessions.delete(clientId);

    try {
      active.session.sendRealtimeInput({
        audioStreamEnd: true,
      });
    } catch {
      // The session may already be closing; close below still releases it.
    }

    active.session.close();
  }

  private handleMessage(
    message: LiveServerMessage,
    events: GeminiLiveEvents,
  ): void {
    const content = message.serverContent;

    if (content?.interrupted) {
      events.onState('interrupted');
    }

    if (content?.inputTranscription?.text) {
      events.onTranscript(
        'candidate',
        content.inputTranscription.text,
      );
    }

    if (content?.outputTranscription?.text) {
      events.onTranscript(
        'agent',
        content.outputTranscription.text,
      );
    }

    for (const part of content?.modelTurn?.parts ?? []) {
      const audio = part.inlineData;

      if (audio?.data && audio.mimeType?.startsWith('audio/pcm')) {
        events.onAudio(audio.mimeType, audio.data);
        events.onState('speaking');
      }
    }

    if (content?.turnComplete) {
      events.onState('listening');
    }

    if (message.goAway) {
      events.onError(
        'The voice service will end this session soon. Stop and restart to continue.',
      );
    }
  }

  private safeStringify(value: unknown): string {
    try {
      return JSON.stringify(value, (_key, item) => {
        if (item instanceof Error) {
          return {
            name: item.name,
            message: item.message,
            stack: item.stack,
          };
        }

        return item;
      });
    } catch {
      return String(value);
    }
  }
}
