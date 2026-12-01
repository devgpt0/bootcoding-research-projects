import { Injectable } from '@nestjs/common';
@Injectable()
export class LanguageService {
  detectPreferredLanguage(text: string): string { return text.trim() ? 'und' : 'unknown'; }
  maintainContext(currentLanguage: string | undefined, newSignal?: string): string { return newSignal?.trim() || currentLanguage || 'unknown'; }
}
