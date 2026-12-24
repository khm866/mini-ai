export type KnowledgeSource = 'starter' | 'user' | 'online' | 'document';

export interface Citation {
  title?: string;
  url: string;
}

export interface KnowledgeEntry {
  id: string;
  title: string;
  summary: string;
  content: string;
  keywords: string[];
  sampleQuestions?: string[];
  embedding?: number[];
  topicKey?: string;
  category: string;
  source: KnowledgeSource;
  citations?: Citation[];
  language: 'bn' | 'en' | 'bilingual';
  createdAt: number;
  updatedAt: number;
}

export type MessageOrigin =
  | 'local-brain'
  | 'local-math'
  | 'local-memory'
  | 'local-system'
  | 'local-nano'
  | 'online-learned'
  | 'unknown-offline';

export interface MatchedEntryRef {
  id: string;
  title: string;
  score: number;
  source: KnowledgeSource;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  origin?: MessageOrigin;
  matchedEntries?: MatchedEntryRef[];
  citations?: Citation[];
  webSources?: string[];
  learnedTopicId?: string;
  suggestedLearnQuery?: string;
  memoryNotice?: string;
  isStreaming?: boolean;
  streamStatus?: string;
  latencyMs?: number;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface PendingLearnItem {
  id: string;
  query: string;
  createdAt: number;
  status: 'pending' | 'learning' | 'failed';
  error?: string;
}

export type LocalRuntimeMode = 'auto' | 'offline-only';

export type VoiceTriggerMode = 'direct' | 'wake-word';

export interface AppSettings {
  runtimeMode: LocalRuntimeMode;
  autoLearnWhenOnline: boolean;
  lastOnlineSyncAt: number | null;
  preferChromeBuiltInAI: boolean;
  alwaysOnVoice: boolean;
  autoSpeakReplies: boolean;
  voiceTriggerMode: VoiceTriggerMode;
  voiceLang: 'bn-BD' | 'en-US';
  keepScreenAwake: boolean;
  soundCues: boolean;
}
