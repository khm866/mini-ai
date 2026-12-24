export type VoiceCommandAction =
  | { type: 'navigate'; tab: 'chat' | 'vault' | 'docs'; feedback: string }
  | { type: 'new-chat'; feedback: string }
  | { type: 'stop-speaking'; feedback: string }
  | { type: 'repeat-last'; feedback: string }
  | { type: 'set-runtime-mode'; mode: 'auto' | 'offline-only'; feedback: string }
  | { type: 'set-trigger-mode'; mode: 'direct' | 'wake-word'; feedback: string }
  | { type: 'set-voice-lang'; lang: 'bn-BD' | 'en-US'; feedback: string }
  | { type: 'toggle-auto-speak'; enabled: boolean; feedback: string }
  | { type: 'pause-voice'; feedback: string }
  | { type: 'learn-online'; topic?: string; feedback: string }
  | { type: 'learn-all-queued'; feedback: string }
  | { type: 'export-backup'; feedback: string }
  | { type: 'toggle-sidebar'; open: boolean; feedback: string }
  | { type: 'show-commands'; feedback: string }
  | { type: 'query'; text: string };

export const WAKE_WORDS_REGEX =
  /^(?:হ্যালো\s*বর্ণ|হাই\s*বর্ণ|ওকে\s*বর্ণ|এই\s*বর্ণ|হে\s*বর্ণ|বর্ণ\s*এআই|বর্ণ|hello\s*borno|hey\s*borno|hi\s*borno|ok\s*borno|borno\s*ai|borno)[,\s।.!?-]*/i;

export interface VoiceCommandExample {
  phrase: string;
  description: string;
  category: 'নেভিগেশন' | 'AI ও শেখা' | 'মোড ও কন্ট্রোল';
}

export const VOICE_COMMAND_GUIDE: VoiceCommandExample[] = [
  { phrase: 'চ্যাট খোলো / Open chat', description: 'চ্যাট পেজে যান', category: 'নেভিগেশন' },
  { phrase: 'জ্ঞান ভাণ্ডার খোলো / Open memory', description: 'লোকাল জ্ঞান তালিকা দেখুন', category: 'নেভিগেশন' },
  { phrase: 'ডকুমেন্ট খোলো / Open backup', description: 'ডকুমেন্ট ও ব্যাকআপ পেজে যান', category: 'নেভিগেশন' },
  { phrase: 'নতুন চ্যাট / New chat', description: 'নতুন কথোপকথন শুরু করুন', category: 'নেভিগেশন' },
  { phrase: 'মনে রাখো ... / Remember ...', description: 'সরাসরি মুখে বলেই ডিভাইসে তথ্য সেভ করুন', category: 'AI ও শেখা' },
  { phrase: 'অনলাইন থেকে শেখো [বিষয়]', description: 'ইন্টারনেট থেকে নতুন বিষয় শিখে সেভ করুন', category: 'AI ও শেখা' },
  { phrase: 'পেন্ডিং সব শেখো', description: 'অফলাইনে জমা রাখা সব প্রশ্ন একসাথে শিখুন', category: 'AI ও শেখা' },
  { phrase: 'আবার বলো / Repeat', description: 'শেষ উত্তরটি পুনরায় শোনান', category: 'AI ও শেখা' },
  { phrase: 'থামো / চুপ করো / Stop', description: 'কথা বলা সাথে সাথে থামান', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'অফলাইন মোড চালু করো', description: 'শুধু লোকাল ডিভাইস মোডে যান', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'হাইব্রিড মোড চালু করো', description: 'প্রয়োজনে অনলাইন থেকে শেখার মোড চালু করুন', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'ওয়েক ওয়ার্ড মোড চালু করো', description: '“হ্যালো বর্ণ” দিয়ে কথা বলা বেছে নিন', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'ভয়েস ভাষা ইংরেজি করো', description: 'শোনার ভাষা পরিবর্তন করুন', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'ব্যাকআপ ডাউনলোড করো', description: 'লোকাল মেমোরির JSON ব্যাকআপ নিন', category: 'মোড ও কন্ট্রোল' },
  { phrase: 'মাইক বন্ধ করো / Pause voice', description: 'ভয়েস শোনা সাময়িক বিরত রাখুন', category: 'মোড ও কন্ট্রোল' },
];

export function stripWakeWord(raw: string): { matched: boolean; remainder: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(WAKE_WORDS_REGEX);
  if (!match) {
    return { matched: false, remainder: trimmed };
  }
  const remainder = trimmed.slice(match[0].length).trim();
  return { matched: true, remainder };
}

// Guard: never hijack normal questions (e.g. "বাংলা ভাষা সম্পর্কে বলো") as app commands
function looksLikeQuestion(text: string): boolean {
  if (/\?/.test(text)) return true;
  return /(^|\s)(কি|কী|কেন|কখন|কোথায়|কোথায়|কীভাবে|কিভাবে|কত|কয়টি|কয়টি|কাকে|কার|কে|কোন|সম্পর্কে|ব্যাখ্যা|অর্থ|ইতিহাস|what|who|when|where|why|how|explain|tell me about|define)(\s|$)/i.test(
    text
  );
}

export function parseVoiceCommand(rawText: string): VoiceCommandAction {
  const cleaned = rawText
    .trim()
    .replace(/[।.!?]+$/g, '')
    .trim();

  if (!cleaned) {
    return { type: 'query', text: '' };
  }

  // Stop speaking / interrupt (always allowed)
  if (
    /^(থামো|থাম|চুপ করো|চুপ|কথা থামাও|পড়া থামাও|stop|stop speaking|be quiet|quiet|cancel speaking)$/i.test(
      cleaned
    )
  ) {
    return { type: 'stop-speaking', feedback: 'কথা বলা থামানো হয়েছে।' };
  }

  // Repeat last answer
  if (
    /^(আবার বলো|আবার বলুন|পুনরায় বলো|রিপিট করো|রিপিট|repeat that|repeat last|say that again|repeat)$/i.test(
      cleaned
    )
  ) {
    return { type: 'repeat-last', feedback: 'শেষ উত্তরটি আবার বলা হচ্ছে।' };
  }

  // Explicit online learning command with optional topic (even if topic is a question!)
  const learnBn = cleaned.match(
    /^(?:অনলাইন থেকে শেখো|অনলাইন থেকে শিখুন|অনলাইনে খোঁজো|ইন্টারনেট থেকে শেখো|অনলাইনে সার্চ করো)[:\s,-]*(.*)$/i
  );
  const learnEn = cleaned.match(
    /^(?:learn online|search online|look up online|research online)[:\s,-]*(.*)$/i
  );
  if (learnBn || learnEn) {
    const topic = (learnBn?.[1] || learnEn?.[1] || '').trim();
    return {
      type: 'learn-online',
      topic: topic || undefined,
      feedback: topic
        ? `অনলাইন থেকে “${topic}” শেখা হচ্ছে।`
        : 'শেষ অজানা বিষয়টি অনলাইন থেকে শেখা হচ্ছে।',
    };
  }

  // If the user is asking a normal question, ALWAYS send it to the AI (never hijack as UI command)
  if (looksLikeQuestion(cleaned)) {
    return { type: 'query', text: cleaned };
  }

  // Pause / mute voice
  if (
    /^(মাইক বন্ধ করো|ভয়েস বন্ধ করো|ভয়েস বন্ধ করো|শোনা বন্ধ করো|মাইক পজ করো|pause voice|mute mic|stop listening|turn off voice|turn off mic)$/i.test(
      cleaned
    )
  ) {
    return { type: 'pause-voice', feedback: 'ভয়েস শোনা বিরত রাখা হয়েছে।' };
  }

  // Voice command guide
  if (/^(ভয়েস কমান্ড|ভয়েস কমান্ড|কমান্ড তালিকা|ভয়েস কমান্ড দেখাও|voice commands|show commands|command list)$/i.test(cleaned)) {
    return { type: 'show-commands', feedback: 'ভয়েস কমান্ড তালিকা খোলা হয়েছে।' };
  }

  // New chat
  if (/^(নতুন চ্যাট|নতুন চ্যাট শুরু করো|নতুন কথোপকথন|নতুন আলোচনা|চ্যাট ক্লিয়ার করো|new chat|start new chat|create chat)$/i.test(cleaned)) {
    return { type: 'new-chat', feedback: 'নতুন চ্যাট শুরু করা হয়েছে।' };
  }

  // Navigation commands (anchored imperative phrases only)
  if (
    /^(জ্ঞান ভাণ্ডার খোলো|জ্ঞানভান্ডার খোলো|জ্ঞান ভাণ্ডারে যাও|মেমোরি খোলো|মেমোরিতে যাও|ভল্ট খোলো|নলেজ ভল্ট খোলো|open vault|open memory|go to vault|show memory|open knowledge)$/i.test(
      cleaned
    )
  ) {
    return { type: 'navigate', tab: 'vault', feedback: 'জ্ঞান ভাণ্ডার খোলা হয়েছে।' };
  }
  if (
    /^(ডকুমেন্ট খোলো|ডকুমেন্টে যাও|ব্যাকআপ খোলো|ব্যাকআপে যাও|ডকুমেন্ট পেজ খোলো|পেন্ডিং তালিকা দেখাও|open docs|open documents|open backup|go to backup|show docs)$/i.test(
      cleaned
    )
  ) {
    return { type: 'navigate', tab: 'docs', feedback: 'ডকুমেন্ট ও ব্যাকআপ পেজ খোলা হয়েছে।' };
  }
  if (/^(চ্যাট খোলো|চ্যাটে যাও|হোমে যাও|হোম পেজে যাও|মূল পেজে যাও|open chat|go to chat|go home|show chat)$/i.test(cleaned)) {
    return { type: 'navigate', tab: 'chat', feedback: 'চ্যাট পেজে যাওয়া হয়েছে।' };
  }

  // Sidebar controls
  if (/^(সাইডবার খোলো|মেনু খোলো|open sidebar|open menu|show menu)$/i.test(cleaned)) {
    return { type: 'toggle-sidebar', open: true, feedback: 'মেনু খোলা হয়েছে।' };
  }
  if (/^(সাইডবার বন্ধ করো|মেনু বন্ধ করো|close sidebar|close menu|hide menu)$/i.test(cleaned)) {
    return { type: 'toggle-sidebar', open: false, feedback: 'মেনু বন্ধ করা হয়েছে।' };
  }

  // Runtime mode switching (strict imperative phrases)
  if (
    /^(অফলাইন মোড|অফলাইন মোড চালু করো|অফলাইন অনলি|অফলাইন অনলি চালু করো|শুধু অফলাইন মোড|offline mode|offline only|go offline|local only)$/i.test(
      cleaned
    )
  ) {
    return {
      type: 'set-runtime-mode',
      mode: 'offline-only',
      feedback: 'অফলাইন অনলি মোড চালু হয়েছে।',
    };
  }
  if (
    /^(হাইব্রিড মোড|হাইব্রিড মোড চালু করো|অনলাইন মোড|অনলাইন মোড চালু করো|অটো মোড|অটো মোড চালু করো|hybrid mode|online mode|auto mode)$/i.test(
      cleaned
    )
  ) {
    return {
      type: 'set-runtime-mode',
      mode: 'auto',
      feedback: 'হাইব্রিড মোড চালু হয়েছে।',
    };
  }

  // Trigger mode switching
  if (/^(ওয়েক ওয়ার্ড মোড|ওয়েক ওয়ার্ড মোড|ওয়েক ওয়ার্ড মোড চালু করো|হ্যালো বর্ণ মোড|wake word mode|enable wake word)$/i.test(cleaned)) {
    return {
      type: 'set-trigger-mode',
      mode: 'wake-word',
      feedback: 'ওয়েক ওয়ার্ড মোড চালু হয়েছে। এখন “হ্যালো বর্ণ” বলে কথা বলুন।',
    };
  }
  if (/^(ডিরেক্ট মোড|ডিরেক্ট মোড চালু করো|সরাসরি কথা মোড|সরাসরি মোড চালু করো|direct mode|always listen mode|disable wake word)$/i.test(cleaned)) {
    return {
      type: 'set-trigger-mode',
      mode: 'direct',
      feedback: 'সরাসরি ভয়েস কন্ট্রোল মোড চালু হয়েছে।',
    };
  }

  // Speech recognition language switching (strict imperative)
  if (/^(ভয়েস ভাষা ইংরেজি|ভয়েস ভাষা ইংরেজি|ভয়েস ভাষা ইংরেজি করো|ইংরেজিতে শোনো|switch to english|english mode|set language english)$/i.test(cleaned)) {
    return {
      type: 'set-voice-lang',
      lang: 'en-US',
      feedback: 'Voice recognition switched to English.',
    };
  }
  if (/^(ভয়েস ভাষা বাংলা|ভয়েস ভাষা বাংলা|ভয়েস ভাষা বাংলা করো|বাংলায় শোনো|বাংলায় শোনো|switch to bengali|switch to bangla|bangla mode|bengali mode|set language bengali)$/i.test(cleaned)) {
    return {
      type: 'set-voice-lang',
      lang: 'bn-BD',
      feedback: 'ভয়েস ভাষা বাংলায় পরিবর্তন করা হয়েছে।',
    };
  }

  // Auto-speak toggle
  if (/^(উত্তর বলা বন্ধ|উত্তর বলা বন্ধ করো|স্পিকার বন্ধ করো|অটো স্পিক বন্ধ করো|mute speaker|turn off speech|disable auto speak)$/i.test(cleaned)) {
    return {
      type: 'toggle-auto-speak',
      enabled: false,
      feedback: 'স্বয়ংক্রিয় উত্তর পড়া বন্ধ করা হয়েছে।',
    };
  }
  if (/^(উত্তর বলা চালু|উত্তর বলা চালু করো|স্পিকার চালু করো|অটো স্পিক চালু করো|unmute speaker|turn on speech|enable auto speak)$/i.test(cleaned)) {
    return {
      type: 'toggle-auto-speak',
      enabled: true,
      feedback: 'স্বয়ংক্রিয় উত্তর পড়া চালু করা হয়েছে।',
    };
  }

  // Backup export
  if (/^(ব্যাকআপ ডাউনলোড|ব্যাকআপ ডাউনলোড করো|ডাউনলোড ব্যাকআপ|মেমোরি ব্যাকআপ নাও|download backup|export backup|export memory)$/i.test(cleaned)) {
    return { type: 'export-backup', feedback: 'লোকাল মেমোরির ব্যাকআপ ডাউনলোড শুরু হচ্ছে।' };
  }

  // Learn all queued offline queries
  if (/^(পেন্ডিং সব শেখো|সবগুলো শেখো|জমা রাখা সব শেখো|learn all queued|learn pending)$/i.test(cleaned)) {
    return { type: 'learn-all-queued', feedback: 'জমা রাখা সব প্রশ্ন অনলাইন থেকে শেখা হচ্ছে।' };
  }

  return { type: 'query', text: cleaned };
}
