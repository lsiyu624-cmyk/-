
export interface Language {
  code: string;
  name: string;
  flag: string;
}

export interface DictionaryEntry {
  id: string;
  term: string;
  phonetic?: string;
  partOfSpeech?: string;
  wordForms?: string[];
  nativeExplanation: string;
  examples: Array<{
    target: string;
    native: string;
  }>;
  usageNotes: string;
  imageUrl?: string;
  timestamp: number;
  targetLang: string;
  nativeLang: string;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', flag: '🇺🇸' },
  { code: 'zh', name: 'Chinese', flag: '🇨🇳' },
  { code: 'es', name: 'Spanish', flag: '🇪🇸' },
  { code: 'fr', name: 'French', flag: '🇫🇷' },
  { code: 'ar', name: 'Arabic', flag: '🇸🇦' },
  { code: 'hi', name: 'Hindi', flag: '🇮🇳' },
  { code: 'pt', name: 'Portuguese', flag: '🇧🇷' },
  { code: 'ru', name: 'Russian', flag: '🇷🇺' },
  { code: 'ja', name: 'Japanese', flag: '🇯🇵' },
  { code: 'bn', name: 'Bengali', flag: '🇧🇩' },
];
