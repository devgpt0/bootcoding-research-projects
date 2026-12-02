import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { GeminiLiveService, type LiveVoiceLanguage } from '../ai/gemini-live.service';
import { VoiceAudioDto, VoiceStartDto } from './dto/voice-session.dto';

const ALLOWED_LANGUAGES: LiveVoiceLanguage[] = ['en', 'hi', 'mr'];
const DEFAULT_QUESTION = 'You find a damaged item while picking an order. What will you do?';

@WebSocketGateway({
  namespace: '/voice-agent',
  maxHttpBufferSize: 128 * 1024,
  cors: {
    origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) => {
      const allowlist = (process.env.VOICE_AGENT_CORS_ORIGIN ?? 'http://localhost:5500,http://127.0.0.1:5500,http://localhost:3000,http://127.0.0.1:3000')
        .split(',').map((value) => value.trim()).filter(Boolean);
      if (!origin || allowlist.includes(origin)) callback(null, true);
      else callback(new Error('Origin is not allowed by the voice agent.'), false);
    },
  },
})
export class VoiceAgentGateway {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(VoiceAgentGateway.name);

  constructor(private readonly live: GeminiLiveService) {}

  handleConnection(client: Socket): void {
    this.logger.log(`Voice client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    this.live.stop(client.id);
    this.logger.log(`Voice client disconnected: ${client.id}`);
  }

  @SubscribeMessage('voice:ping')
  handlePing(@MessageBody() data: { message?: string }, @ConnectedSocket() client: Socket) {
    return { event: 'voice:pong', data: { message: data?.message ?? 'Hello from NestJS', clientId: client.id } };
  }

  @SubscribeMessage('voice:start')
  async start(@ConnectedSocket() client: Socket, @MessageBody() body: unknown = {}): Promise<void> {
    try {
      if (!body || typeof body !== 'object') throw new Error('Voice session settings are required.');
      const request = body as VoiceStartDto;
      const roleValue = request.role ?? 'Picker & Packer';
      const language = request.language ?? 'en';
      const question = request.question ?? DEFAULT_QUESTION;
      if (typeof roleValue !== 'string' || roleValue.length > 120) {
        throw new Error('Role must be text of at most 120 characters.');
      }
      if (!ALLOWED_LANGUAGES.includes(language as LiveVoiceLanguage)) {
        throw new Error('Live voice supports English, Hindi, and Marathi.');
      }
      if (typeof question !== 'string' || question.trim().length < 2 || question.length > 400) {
        throw new Error('The assessment question must be text of at most 400 characters.');
      }

      const sessionId = await this.live.start(client.id, {
        role: roleValue.trim() || 'Picker & Packer',
        language: language as LiveVoiceLanguage,
        question: question.trim(),
      }, {
        onAudio: (mimeType, data) => client.emit('voice:audio-response', { mimeType, data }),
        onTranscript: (speaker, text) => client.emit('voice:transcript', { speaker, text }),
        onState: (state) => client.emit('voice:state', { state }),
        onClosed: () => client.emit('voice:stopped', { reason: 'session-closed' }),
        onError: (message) => client.emit('voice:error', { message }),
      });
      client.emit('voice:started', {
        sessionId,
        input: { mimeType: 'audio/pcm;rate=16000', encoding: 'signed 16-bit little-endian mono PCM' },
        output: { mimeType: 'audio/pcm;rate=24000', encoding: 'signed 16-bit little-endian mono PCM' },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not start the voice conversation.';
      client.emit('voice:error', { message });
    }
  }

  @SubscribeMessage('voice:audio')
  receiveAudio(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): void {
    try {
      const audio = body && typeof body === 'object' && 'audio' in body ? (body as VoiceAudioDto).audio : undefined;
      if (typeof audio !== 'string') throw new Error('Send audio as a base64 string in the audio field.');
      if (audio.length > 90_000) throw new Error('Audio frame is too large.');
      this.live.sendAudio(client.id, audio);
    } catch (error) {
      client.emit('voice:error', { message: error instanceof Error ? error.message : 'Audio could not be processed.' });
    }
  }

  @SubscribeMessage('voice:stop')
  stop(@ConnectedSocket() client: Socket): void {
    this.live.stop(client.id);
    client.emit('voice:stopped', { reason: 'client-request' });
  }
}
