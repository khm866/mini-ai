import { KnowledgeEntry, MatchedEntryRef, MessageOrigin } from '../types/ai';
import { saveKnowledgeEntry } from './localDB';

export interface LocalEngineReply {
  text: string;
  origin: MessageOrigin;
  matchedEntries: MatchedEntryRef[];
  matchedEntry?: KnowledgeEntry;
  learnedEntry?: KnowledgeEntry;
  suggestedLearnQuery?: string;
  latencyMs: number;
}

interface ChromeLanguageModelSession {
  prompt: (input: string) => Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelFactory {
  availability?: () => Promise<string>;
  create: (options?: { systemPrompt?: string }) => Promise<ChromeLanguageModelSession>;
}

const BN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const STOP_WORDS = new Set([
  'কি',
  'কী',
  'কে',
  'কাকে',
  'কার',
  'কেন',
  'কখন',
  'কোথায়',
  'কোথায়',
  'কীভাবে',
  'কিভাবে',
  'কত',
  'কয়টি',
  'কয়টি',
  'কোন',
  'কোনটি',
  'সম্পর্কে',
  'বিষয়ে',
  'বিষয়ে',
  'ব্যাপারে',
  'বলো',
  'বলেন',
  'বলুন',
  'বলতে',
  'জানতে',
  'জানো',
  'জানেন',
  'চাই',
  'দাও',
  'দিন',
  'দেন',
  'একটু',
  'আমাকে',
  'আমার',
  'আমি',
  'তুমি',
  'তোমার',
  'আপনি',
  'আপনার',
  'এটা',
  'এই',
  'ওই',
  'সেটা',
  'হয়',
  'হয়',
  'হলো',
  'হল',
  'হবে',
  'করে',
  'করা',
  'করতে',
  'আছে',
  'থাকে',
  'নাকি',
  'না',
  'বা',
  'এবং',
  'আর',
  'এর',
  'এতে',
  'এটার',
  'এটি',
  'এটির',
  'ওটা',
  'ওটার',
  'সেটিতে',
  'তাতে',
  'তার',
  'কতো',
  'কয়টা',
  'কয়টা',
  'কতটা',
  'কতটি',
  'কিসে',
  'কোনটা',
  'দিয়ে',
  'দিয়ে',
  'করলে',
  'হলে',
  'থাকলে',
  'সাথে',
  'একসাথে',
  'জন্য',
  'থেকে',
  'মধ্যে',
  'নিয়ে',
  'নিয়ে',
  'একটা',
  'একটি',
  'কোনো',
  'কোনও',
  'সব',
  'সম্পূর্ণ',
  'সাধারণ',
  'দেখাও',
  'টা',
  'টি',
  'গুলো',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'do',
  'does',
  'did',
  'what',
  'who',
  'when',
  'where',
  'why',
  'how',
  'which',
  'many',
  'much',
  'about',
  'tell',
  'me',
  'my',
  'please',
  'explain',
  'define',
  'can',
  'could',
  'you',
  'your',
  'a',
  'an',
  'of',
  'in',
  'on',
  'for',
  'to',
  'and',
  'or',
  'with',
  'it',
  'this',
  'that',
]);

// Words that are too generic to justify a match on their own
const GENERIC_SINGLE_TERMS = new Set([
  'কাজ',
  'তথ্য',
  'সময়',
  'সময়',
  'ভালো',
  'ভাল',
  'মানুষ',
  'নতুন',
  'ব্যবহার',
  'তৈরি',
  'সহজ',
  'বড়',
  'বড়',
  'ছোট',
  'দিন',
  'রাত',
  'পানি',
  'কোড',
  'ভাষা',
  'প্রশ্ন',
  'উত্তর',
  'ai',
  'info',
  'work',
  'make',
  'use',
  'good',
  'new',
  'time',
  'data',
  'code',
  'water',
]);

const SPECIFIC_FACT_QUESTION_REGEX =
  /(কয়টি|কয়টি|কয়টা|কয়টা|কতগুলো|কতজন|কত\s|কত$|তাপমাত্রা|বয়স|বয়স|জনসংখ্যা|আয়তন|আয়তন|উচ্চতা|দূরত্ব|মূল্য|দাম|কবে|কোন\s*সাল|কোন\s*বছর|কেন\s|পার্থক্য|তুলনা|কিভাবে\s*তৈরি|কীভাবে\s*তৈরি|উপকারিতা|অপকারিতা|লিস্ট|তালিকা|উদাহরণ|how\s+many|how\s+much|how\s+old|how\s+far|how\s+tall|when\s+(?:was|did|is)|what\s+year|population|temperature|distance|difference\s+between|price\s+of)/i;

// Queries asking for real-time/changing information must always hit live web search when online
const TIME_SENSITIVE_QUERY_REGEX =
  /(আজকের\s*(?:খবর|সংবাদ|তাপমাত্রা|আবহাওয়া|আবহাওয়া|ম্যাচ|খেলা|দাম|রেট|টাকার\s*রেট)|আজ\s*(?:বৃষ্টি|আবহাওয়া|আবহাওয়া|খবর|সংবাদ|কত\s*ডিগ্রি)|এখনকার\s*(?:খবর|আবহাওয়া|আবহাওয়া|তাপমাত্রা)|সর্বশেষ|ব্রেকিং|লাইভ|সাম্প্রতিক|গতকালের|এই\s*মুহূর্তে|বর্তমান\s*(?:আবহাওয়া|আবহাওয়া|তাপমাত্রা|দাম|রেট|প্রধানমন্ত্রী|প্রেসিডেন্ট|রাষ্ট্রপতি)|আবহাওয়া|আবহাওয়া|বৃষ্টির\s*সম্ভাবনা|ডলারের\s*দাম|সোনার\s*দাম|স্বর্ণের\s*দাম|শেয়ার\s*বাজার|today'?s\s*(?:news|weather|match|score|price|rate)|latest\s*news|breaking\s*news|current\s*(?:weather|temperature|price|news|score)|live\s*score|weather\s+(?:in|at|of|today)|forecast|dollar\s*rate|gold\s*price|stock\s*price|news\s+today|right\s*now)/i;

export function isTimeSensitiveQuery(query: string): boolean {
  return TIME_SENSITIVE_QUERY_REGEX.test(query.trim());
}

export function hasBengali(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

export function normalizeDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

const BN_SPOKEN_NUMBERS: Array<[RegExp, string]> = [
  [/তিন\s*দশমিক\s*তিন|তিন\s*পয়েন্ট\s*তিন|তিন\s*পয়েন্ট\s*তিন/g, '3.3'],
  [/দুই\s*দশমিক\s*তিন/g, '2.3'],
  [/তিন\s*দশমিক\s*ছয়|তিন\s*দশমিক\s*ছয়/g, '3.6'],
  [/(^|\s)(আটত্রিশ)(\s|$)/g, '$138$3'],
  [/(^|\s)(তিরিশ|ত্রিশ)(\s|$)/g, '$130$3'],
  [/(^|\s)(পাঁচ|পাচ)(\s|$)/g, '$15$3'],
  [/(^|\s)(চার)(\s|$)/g, '$14$3'],
  [/(^|\s)(তিন)(\s|$)/g, '$13$3'],
  [/(^|\s)(দুই|দুটি|দুটো)(\s|$)/g, '$12$3'],
  [/(^|\s)(এক|একটি|একটা)(\s|$)/g, '$11$3'],
  [/(^|\s)(আট)(\s|$)/g, '$18$3'],
  [/(^|\s)(দশ)(\s|$)/g, '$110$3'],
  [/(^|\s)(বারো|বার)(\s|$)/g, '$112$3'],
  [/(^|\s)(ষোল|ষোলো)(\s|$)/g, '$116$3'],
  [/(^|\s)(চব্বিশ)(\s|$)/g, '$124$3'],
];

function normalizeSpokenNumbers(text: string): string {
  let out = normalizeDigits(text).normalize('NFC');
  for (const [rx, repl] of BN_SPOKEN_NUMBERS) {
    out = out.replace(rx, repl);
  }
  return out;
}

// Phonetic & orthographic normalization so slight spelling/STT differences collapse cleanly
export function canonicalizeText(text: string): string {
  return normalizeSpokenNumbers(text)
    .toLowerCase()
    .replace(/য়|য়/g, 'য')
    .replace(/ড়|ড়/g, 'ড')
    .replace(/ঢ়|ঢ়/g, 'ঢ')
    .replace(/ঈ/g, 'ই')
    .replace(/ঊ/g, 'উ')
    .replace(/ণ/g, 'ন')
    .replace(/[শষ]/g, 'স')
    .replace(/ী/g, 'ি')
    .replace(/ূ/g, 'ু')
    .replace(/ঁ/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Safe Bengali & English suffix stripping that preserves valid roots
function normalizeWord(word: string): string {
  if (/[\u0980-\u09FF]/.test(word)) {
    let stripped = word.replace(
      /(গুলোর|গুলার|গুলো|গুলা|দের|খানার|খানা|সমূহ|টার|টির|য়ের|যের|ের|তে|য়ে|যে|কে|টা|টি)$/,
      ''
    );
    // Strip locative 'য়'/'য' after a vowel sign (e.g. তাপমাত্রায -> তাপমাত্রা, জেলায -> জেলা)
    if (stripped.length >= 4 && /[ািীুূেৈোৌ]য$/.test(stripped)) {
      const base = stripped.slice(0, -1);
      if (base.length >= 3) stripped = base;
    }
    if (stripped.length >= 3) {
      if (stripped.length >= 4 && /[রে]$/.test(stripped)) {
        const deeper = stripped.slice(0, -1);
        if (deeper.length >= 3) return deeper;
      }
      return stripped;
    }
    return word;
  }
  if (/^[a-z]+$/.test(word) && word.length > 4) {
    if (word.endsWith('ies') && word.length > 4) {
      return `${word.slice(0, -3)}y`;
    }
    return word.replace(/(ings|ing|ers|es|ed|s)$/, '');
  }
  return word;
}

// Concept synonym clusters bridging formal/casual Bengali, synonyms, Banglish, and English
const CONCEPT_CLUSTERS: Record<string, string[]> = {
  c_water: ['পানি', 'জল', 'পানির', 'জলের', 'pani', 'panir', 'jol', 'joler', 'water'],
  c_boil: [
    'ফোট',
    'ফুটা',
    'ফোটে',
    'ফুটে',
    'ফোটার',
    'ফুটার',
    'ফুটানো',
    'ফোটানো',
    'স্ফুটনাঙ্ক',
    'স্ফুটন',
    'boil',
    'boiling',
    'fote',
    'futa',
    'futar',
    'fotar',
  ],
  c_freeze: ['বরফ', 'জমে', 'জমাট', 'হিমাঙ্ক', 'freeze', 'freezing', 'ice', 'borof'],
  c_temp: [
    'তাপমাত্রা',
    'তাপমাত্র',
    'ডিগ্রি',
    'সেলসিয়াস',
    'সেলসিয়াস',
    'ফারেনহাইট',
    'উষ্ণতা',
    'temp',
    'temperature',
    'degree',
    'celsius',
    'fahrenheit',
    'tapmatra',
    'digri',
  ],
  c_district: [
    'জেলা',
    'জেলার',
    'জেলায়',
    'জেলায়',
    'ডিস্ট্রিক্ট',
    'jela',
    'jelar',
    'zila',
    'zilla',
    'district',
  ],
  c_division: ['বিভাগ', 'বিভাগের', 'bivag', 'bibhag', 'division'],
  c_bangladesh: ['বাংলাদেশ', 'বাংলাদেশের', 'বাংলাদেশে', 'bangladesh', 'bangladeshe', 'bangladesher', 'bd'],
  c_capital: ['রাজধানী', 'রাজধানি', 'rajdhani', 'capital'],
  c_dhaka: ['ঢাকা', 'ঢাকার', 'ঢাকায়', 'ঢাকায়', 'dhaka'],
  c_country: ['দেশ', 'দেশের', 'রাষ্ট্র', 'country', 'nation', 'desh'],
  c_count: [
    'কয়টি',
    'কয়টি',
    'কয়টা',
    'কয়টা',
    'কতটি',
    'কতটা',
    'কতগুলো',
    'কতজন',
    'সংখ্যা',
    'মোট',
    'হিসাব',
    'count',
    'total',
    'number',
    'koita',
    'koyta',
    'koiti',
    'koyti',
    'shongkha',
    'songkha',
    'mot',
  ],
  c_live: [
    'থাকি',
    'থাকেন',
    'থাকো',
    'বাস',
    'বসবাস',
    'বাসা',
    'বাড়ি',
    'বাড়ি',
    'ঠিকানা',
    'live',
    'stay',
    'home',
    'house',
    'address',
    'thaki',
    'basa',
    'bari',
    'thika',
  ],
  c_city: ['শহর', 'শহরে', 'নগর', 'নগরে', 'city', 'town', 'shahar', 'shohor'],
  c_favorite: [
    'পছন্দ',
    'প্রিয়',
    'প্রিয়',
    'ভালোবাসি',
    'ভালবাসি',
    'ভালোলাগে',
    'favorite',
    'favourite',
    'like',
    'love',
    'prefer',
    'pochondo',
    'priyo',
    'bhalobashi',
  ],
  c_tea: ['চা', 'চায়ের', 'চায়ের', 'cha', 'tea'],
  c_coffee: ['কফি', 'coffee', 'kofi'],
  c_drink: ['পানীয়', 'পানীয়', 'ড্রিংক', 'drink', 'beverage', 'paniyo'],
  c_food: ['খাবার', 'খাদ্য', 'food', 'khabar', 'meal'],
  c_name: ['নাম', 'পরিচয়', 'পরিচয়', 'naam', 'name'],
  c_age: ['বয়স', 'বয়স', 'age', 'boyosh'],
  c_population: ['জনসংখ্যা', 'লোকসংখ্যা', 'মানুষের', 'population', 'jonoshongkha'],
  c_area: ['আয়তন', 'আয়তন', 'ক্ষেত্রফল', 'area', 'size', 'ayoton'],
  c_price: ['দাম', 'মূল্য', 'খরচ', 'দর', 'price', 'cost', 'rate', 'dam', 'mullo'],
  c_weather: ['আবহাওয়া', 'আবহাওয়া', 'বৃষ্টি', 'রোদ', 'weather', 'abhawa', 'rain', 'forecast'],
  c_news: ['খবর', 'সংবাদ', 'নিউজ', 'news', 'khobor', 'songbad'],
  c_pm: ['প্রধানমন্ত্রী', 'pm', 'prime minister', 'prodhanmontri'],
  c_president: ['রাষ্ট্রপতি', 'প্রেসিডেন্ট', 'president', 'rashtropoti'],
  c_currency: ['মুদ্রা', 'টাকা', 'currency', 'money', 'mudra', 'taka'],
  c_language: ['ভাষা', 'ল্যাঙ্গুয়েজ', 'language', 'bhasha', 'vasa'],
  c_river: ['নদী', 'নদ', 'river', 'nodi'],
  c_sun: ['সূর্য', 'রবি', 'sun', 'surjo'],
  c_earth: ['পৃথিবী', 'ধরিত্রী', 'earth', 'world', 'prithibi'],
  c_moon: ['চাঁদ', 'চন্দ্র', 'moon', 'chand', 'chad'],
  c_year: ['সাল', 'বছর', 'সনে', 'year', 'sal', 'bochor'],
  c_birth: ['জন্ম', 'জন্মেছিলেন', 'জন্মসাল', 'জন্মতারিখ', 'born', 'birth', 'birthday', 'jonmo'],
  c_death: ['মৃত্যু', 'মারা', 'died', 'death', 'mrittu'],
  c_invent: ['আবিষ্কার', 'উদ্ভাবন', 'বানিয়েছেন', 'তৈরি', 'invent', 'discover', 'creator', 'founder', 'abishkar'],
  c_work: ['কাজ', 'অফিস', 'চাকরি', 'পেশা', 'work', 'job', 'office', 'kaj', 'chakri'],
  c_phone: ['মোবাইল', 'ফোন', 'স্মার্টফোন', 'phone', 'mobile', 'smartphone'],
  c_computer: ['কম্পিউটার', 'পিসি', 'ল্যাপটপ', 'computer', 'pc', 'laptop'],
  c_book: ['বই', 'পুস্তক', 'গ্রন্থ', 'book', 'boi'],
  c_height: ['উচ্চতা', 'লম্বা', 'height', 'tall', 'ucchota'],
  c_distance: ['দূরত্ব', 'কতদূর', 'distance', 'far', 'durotto'],
  c_speed: ['গতি', 'স্পিড', 'বেগ', 'speed', 'velocity', 'goti'],
  c_planet: ['গ্রহ', 'প্ল্যানেট', 'planet', 'groho'],
  c_human: ['মানুষ', 'মানব', 'মানবদেহ', 'শরীর', 'human', 'body', 'manush', 'shorir'],
  c_blood: ['রক্ত', 'ব্লাড', 'blood', 'rokto'],
  c_heart: ['হৃদপিণ্ড', 'হৃদপিন্ড', 'হার্ট', 'heart', 'hridpindo'],
  c_oxygen: ['অক্সিজেন', 'oxygen'],
  c_gold: ['সোনা', 'স্বর্ণ', 'gold', 'shona', 'sworno'],
  c_independence: ['স্বাধীনতা', 'স্বাধীন', 'মুক্তিযুদ্ধ', 'independence', 'shadhinota', '1971'],
  c_flag: ['পতাকা', 'ফ্ল্যাগ', 'flag', 'potaka'],
  c_anthem: ['সঙ্গীত', 'সংগীত', 'জাতীয় সংগীত', 'anthem', 'shongit'],
  // Electronics, microcontrollers, hardware, symptoms & programming clusters
  c_pin: ['পিন', 'পিনের', 'পিনে', 'পিনগুলো', 'পিনগুলোতে', 'পিনআউট', 'জিপিআইও', 'সংযোগ', 'pin', 'pins', 'pinout', 'gpio', 'gpios'],
  c_voltage: ['ভোল্ট', 'ভোল্টেজ', 'পাওয়ার', 'পাওয়ার', 'কারেন্ট', 'ভোল্টেজে', 'volt', 'voltage', 'power', 'amp', 'ampere', 'current', '3.3v', '5v', '33v'],
  c_wifi: ['ওয়াইফাই', 'ওয়াইফাই', 'ওয়াইফাইয়ের', 'ওয়াইফাইয়ের', 'নেটওয়ার্ক', 'নেটওয়ার্ক', 'ইন্টারনেট', 'ওয়্যারলেস', 'ওয়্যারলেস', 'wifi', 'wi-fi', 'wireless', 'network', 'internet'],
  c_bluetooth: ['ব্লুটুথ', 'bluetooth', 'ble'],
  c_memory: ['মেমোরি', 'র‍্যাম', 'রম', 'ফ্ল্যাশ', 'স্টোরেজ', 'memory', 'ram', 'rom', 'flash', 'sram', 'psram', 'storage'],
  c_core: ['কোর', 'প্রসেসর', 'সিপিইউ', 'ক্লক', 'ফ্রিকোয়েন্সি', 'core', 'cores', 'processor', 'cpu', 'clock', 'frequency', 'mhz', 'ghz'],
  c_sensor: ['সেন্সর', 'sensor', 'sensors'],
  c_analog: ['অ্যানালগ', 'এনালগ', 'সিগন্যাল', 'এডিসি', 'ডিএসি', 'পিডব্লিউএম', 'মাপতে', 'মাপা', 'adc', 'adc2', 'adc1', 'dac', 'analog', 'pwm', 'touch', 'signal'],
  c_protocol: ['প্রোটোকল', 'প্রটোকল', 'protocol', 'protocols', 'ইন্টারফেস', 'interface', 'আইটুসি', 'এসপিআই', 'ইউআর্ট', 'সিরিয়াল', 'সিরিয়াল', 'i2c', 'spi', 'uart', 'serial', 'can', 'i2s'],
  c_code: ['কোড', 'প্রোগ্রাম', 'প্রোগ্রামিং', 'সিনট্যাক্স', 'ল্যাঙ্গুয়েজ', 'কোডিং', 'code', 'program', 'programming', 'ide', 'micropython', 'arduino', 'python'],
  c_sleep: ['স্লিপ', 'ডিপ স্লিপ', 'ব্যাটারি', 'চার্জ', 'সাশ্রয়', 'সাশ্রয়', 'sleep', 'deep sleep', 'low power', 'battery', 'energy'],
  c_damage: ['নষ্ট', 'পুড়ে', 'পুড়ে', 'জ্বলে', 'ক্ষতি', 'বিপদ', 'ঝুঁকি', 'সতর্কতা', 'ভুল', 'ঝামেলা', 'সমস্যা', 'সংঘাত', 'ঘটবে', 'damage', 'burn', 'fry', 'break', 'problem', 'issue', 'conflict', 'error', 'mistake', 'limit', 'danger'],
  c_boot: ['রিস্টার্ট', 'রিসেট', 'বুট', 'আটকে', 'রিস্টার্ট', 'বুটলুপ', 'আপলোড', 'restart', 'reboot', 'reset', 'boot', 'bootloop', 'stuck', 'strapping', 'upload'],
  c_input_only: ['ইনপুট', 'input-only', 'input', '34', '39'],
  c_camera: ['ক্যামেরা', 'ছবি', 'ভিডিও', 'ফেস', 'camera', 'cam', 'esp32-cam', 'photo', 'video', 'stream'],
  c_light: ['লাইট', 'বাতি', 'ফ্যান', 'সুইচ', 'স্মার্ট হোম', 'রিলে', 'অটোমেশন', 'light', 'bulb', 'fan', 'switch', 'relay', 'smart home', 'automation'],
};

const CONCEPT_LOOKUP = new Map<string, string>();
for (const [conceptId, variants] of Object.entries(CONCEPT_CLUSTERS)) {
  for (const v of variants) {
    const canon = canonicalizeText(v);
    if (canon) {
      CONCEPT_LOOKUP.set(canon, conceptId);
      const norm = normalizeWord(canon);
      if (norm) CONCEPT_LOOKUP.set(norm, conceptId);
    }
  }
}

// Keep question-count tokens tracked separately so they boost precision without breaking stop-word filtering
const COUNT_QUERY_WORDS = new Set(
  CONCEPT_CLUSTERS.c_count.map((w) => canonicalizeText(w))
);

// Build normalized stop-word set once
const CANON_STOP_WORDS = new Set(
  Array.from(STOP_WORDS).map((w) => canonicalizeText(w))
);

// Also ignore common Banglish filler/stop words so Banglish paraphrases match cleanly
const BANGLISH_STOP_WORDS = new Set([
  'ki',
  'kee',
  'koto',
  'kothay',
  'kothai',
  'keno',
  'kivabe',
  'kibhabe',
  'kokhon',
  'konta',
  'konti',
  'ase',
  'ache',
  'hoi',
  'hoy',
  'hobe',
  'bolo',
  'bolen',
  'bolun',
  'jante',
  'chai',
  'dao',
  'den',
  'din',
  'amar',
  'ami',
  'tumi',
  'tomar',
  'apni',
  'apnar',
  'eta',
  'ei',
  'ta',
  'ti',
  'te',
  'er',
  'ar',
  'ba',
  'na',
  'kore',
  'kora',
  'thake',
  'somporke',
  'bishoye',
  'ektu',
]);

// Map canonical word to its concept ID if known, otherwise return the normalized word
export function toConceptToken(word: string): string {
  const canon = canonicalizeText(word);
  if (!canon) return '';
  const direct = CONCEPT_LOOKUP.get(canon);
  if (direct) return direct;
  const norm = normalizeWord(canon);
  return CONCEPT_LOOKUP.get(norm) ?? norm;
}

export function tokenize(text: string): string[] {
  const cleaned = canonicalizeText(text);
  const raw = cleaned.split(' ').filter(Boolean);
  const tokens: string[] = [];
  for (const w of raw) {
    if (CANON_STOP_WORDS.has(w) || BANGLISH_STOP_WORDS.has(w)) continue;
    const norm = normalizeWord(w);
    if (!norm || norm.length < 2) continue;
    if (CANON_STOP_WORDS.has(norm) || BANGLISH_STOP_WORDS.has(norm)) continue;
    tokens.push(norm);
  }
  return tokens;
}

export function tokenizeConcepts(text: string): string[] {
  const cleaned = canonicalizeText(text);
  const raw = cleaned.split(' ').filter(Boolean);
  const concepts: string[] = [];
  for (const w of raw) {
    if (COUNT_QUERY_WORDS.has(w)) {
      concepts.push('c_count');
      continue;
    }
    if (CANON_STOP_WORDS.has(w) || BANGLISH_STOP_WORDS.has(w)) continue;
    const c = toConceptToken(w);
    if (!c || c.length < 2) continue;
    if (CANON_STOP_WORDS.has(c) || BANGLISH_STOP_WORDS.has(c)) continue;
    concepts.push(c);
  }
  return concepts;
}

// Character 3-gram Dice similarity (handles STT typos, Banglish spelling shifts, inflections, reordering)
export function charTrigramDice(a: string, b: string): number {
  const sa = canonicalizeText(a).replace(/\s+/g, '');
  const sb = canonicalizeText(b).replace(/\s+/g, '');
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  if (sa.length < 3 || sb.length < 3) {
    return sa.includes(sb) || sb.includes(sa) ? 0.75 : 0;
  }
  const buildSet = (s: string): Set<string> => {
    const set = new Set<string>();
    for (let i = 0; i <= s.length - 3; i += 1) {
      set.add(s.slice(i, i + 3));
    }
    return set;
  };
  const setA = buildSet(sa);
  const setB = buildSet(sb);
  let intersect = 0;
  for (const g of setA) {
    if (setB.has(g)) intersect += 1;
  }
  return (2 * intersect) / (setA.size + setB.size);
}

// Vector cosine similarity for Gemini embedding semantic paraphrase matching
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function findBestEmbeddingMatch(
  queryEmbedding: number[],
  entries: KnowledgeEntry[],
  threshold = 0.84
): { entry: KnowledgeEntry; similarity: number } | null {
  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) return null;
  let bestEntry: KnowledgeEntry | null = null;
  let bestSim = 0;
  for (const entry of entries) {
    if (!Array.isArray(entry.embedding) || entry.embedding.length !== queryEmbedding.length) {
      continue;
    }
    const sim = cosineSimilarity(queryEmbedding, entry.embedding);
    if (sim > bestSim) {
      bestSim = sim;
      bestEntry = entry;
    }
  }
  if (bestEntry && bestSim >= threshold) {
    return { entry: bestEntry, similarity: bestSim };
  }
  return null;
}

// Append a newly recognized phrasing to entry.sampleQuestions (deduped, capped)
export function buildUpdatedSampleQuestions(
  existing: string[] | undefined,
  newPhrase: string,
  maxItems = 12
): string[] | null {
  const cleanedNew = newPhrase.trim();
  if (cleanedNew.length < 3) return null;
  const canonNew = canonicalizeText(cleanedNew);
  const current = Array.isArray(existing) ? existing.filter(Boolean) : [];
  if (current.some((q) => canonicalizeText(q) === canonNew)) return null;
  const updated = [cleanedNew, ...current];
  return updated.slice(0, maxItems);
}

// Safe recursive-descent math expression evaluator (no eval)
function tryEvaluateMath(query: string): { expr: string; result: number } | null {
  let normalized = normalizeDigits(query).toLowerCase().trim();
  // Replace Bengali math words & spoken STT variants
  normalized = normalized
    .replace(/\bযোগ\b|\bপ্লাস\b|\bplus\b/g, '+')
    .replace(/\bবিয়োগ\b|\bবিয়োগ\b|\bমাইনাস\b|\bminus\b/g, '-')
    .replace(/\bগুণ\b|\bগুন\b|\bইনটু\b|\btimes\b|\bmultiplied by\b/g, '*')
    .replace(/\bভাগ\b|\bডিভাইডেড বাই\b|\bdivided by\b/g, '/')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\bএর\s*বর্গমূল\b/g, '');

  // Handle "50 থেকে 12 বাদ দিলে" / "50 থেকে 12 বিয়োগ"
  const bnSub = normalized.match(/^(\d+(?:\.\d+)?)\s*থেকে\s*(\d+(?:\.\d+)?)\s*(?:বাদ দিলে|বিয়োগ|বিয়োগ|-)/);
  if (bnSub) {
    const a = parseFloat(bnSub[1]);
    const b = parseFloat(bnSub[2]);
    return { expr: `${a} - ${b}`, result: a - b };
  }

  // Percentage phrasing: "100 এর 15%" or "15% of 100"
  const bnPct = normalized.match(/(\d+(?:\.\d+)?)\s*এর\s*(\d+(?:\.\d+)?)\s*(?:%|শতাংশ|পার্সেন্ট)/);
  if (bnPct) {
    const base = parseFloat(bnPct[1]);
    const pct = parseFloat(bnPct[2]);
    return { expr: `${base} × ${pct}%`, result: (base * pct) / 100 };
  }
  const enPct = normalized.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s*of\s*(\d+(?:\.\d+)?)/);
  if (enPct) {
    const pct = parseFloat(enPct[1]);
    const base = parseFloat(enPct[2]);
    return { expr: `${pct}% of ${base}`, result: (base * pct) / 100 };
  }

  // Extract pure arithmetic snippet
  const cleaned = normalized
    .replace(/(কত|হয়|হয়|সমান|হবে|বলো|calculate|what is|equals|equal to|=|\?|।)/g, ' ')
    .trim();

  // Handle sqrt(x)
  const sqrtExpanded = cleaned.replace(/sqrt\(\s*([\d.]+)\s*\)/g, (_, n) =>
    String(Math.sqrt(parseFloat(n)))
  );

  if (!/^[0-9+\-*/().%\s^]+$/.test(sqrtExpanded)) return null;
  if (!/[+\-*/^%]/.test(sqrtExpanded)) return null;

  const tokens = sqrtExpanded.match(/\d+(?:\.\d+)?|[+\-*/^()%]/g);
  if (!tokens || tokens.length < 3) return null;

  let pos = 0;
  function peek() {
    return tokens![pos];
  }
  function consume() {
    return tokens![pos++];
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else left %= right;
    }
    return left;
  }

  function parsePower(): number {
    let left = parseFactor();
    if (peek() === '^') {
      consume();
      const right = parsePower();
      left = Math.pow(left, right);
    }
    return left;
  }

  function parseFactor(): number {
    const t = peek();
    if (t === '(') {
      consume();
      const val = parseExpression();
      if (peek() === ')') consume();
      return val;
    }
    if (t === '-') {
      consume();
      return -parseFactor();
    }
    if (t === '+') {
      consume();
      return parseFactor();
    }
    const num = parseFloat(consume());
    if (Number.isNaN(num)) throw new Error('Invalid number');
    return num;
  }

  try {
    const result = parseExpression();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return { expr: sqrtExpanded.trim(), result };
  } catch {
    return null;
  }
}

export async function detectChromeBuiltInAI(): Promise<boolean> {
  try {
    const g = globalThis as unknown as {
      LanguageModel?: ChromeLanguageModelFactory;
      ai?: { languageModel?: ChromeLanguageModelFactory };
    };
    const factory = g.LanguageModel ?? g.ai?.languageModel;
    if (!factory) return false;
    if (factory.availability) {
      const status = await factory.availability();
      return status === 'readily' || status === 'available' || status === 'after-download';
    }
    return typeof factory.create === 'function';
  } catch {
    return false;
  }
}

async function tryChromeBuiltInSynthesize(
  query: string,
  contextEntries: KnowledgeEntry[],
  isBn: boolean
): Promise<string | null> {
  try {
    const g = globalThis as unknown as {
      LanguageModel?: ChromeLanguageModelFactory;
      ai?: { languageModel?: ChromeLanguageModelFactory };
    };
    const factory = g.LanguageModel ?? g.ai?.languageModel;
    if (!factory) return null;
    const context = contextEntries
      .map((e, i) => `[${i + 1}] ${e.title}: ${e.content}`)
      .join('\n\n');
    const session = await factory.create({
      systemPrompt: isBn
        ? 'তুমি একজন অফলাইন বাংলা ও ইংরেজি সহকারী। শুধু প্রদত্ত লোকাল তথ্য ব্যবহার করে সংক্ষিপ্ত ও স্পষ্ট বাংলায় উত্তর দাও। যদি প্রদত্ত তথ্যে উত্তর না থাকে, তাহলে EXACTLY "__NO_LOCAL_ANSWER__" রিটার্ন করো।'
        : 'You are an offline local assistant. Answer concisely using ONLY the provided local context. If the answer is not in the context, return EXACTLY "__NO_LOCAL_ANSWER__".',
    });
    const output = await session.prompt(`Context:\n${context}\n\nQuestion: ${query}`);
    session.destroy?.();
    const cleaned = output?.trim();
    if (!cleaned || cleaned.includes('__NO_LOCAL_ANSWER__')) return null;
    return cleaned;
  } catch {
    return null;
  }
}

const GENERIC_CONCEPT_IDS = new Set([
  'c_work',
  'c_water',
  'c_food',
  'c_language',
  'c_human',
  'c_year',
  'c_count',
  ...Array.from(GENERIC_SINGLE_TERMS).map((w) => toConceptToken(w)),
]);

interface ScoredMatch {
  entry: KnowledgeEntry;
  score: number;
  coverage: number;
  exactTitleMatch: boolean;
  nonGenericMatches: number;
  bestPhraseSimilarity: number;
}

function scoreKnowledgeEntries(query: string, entries: KnowledgeEntry[]): ScoredMatch[] {
  // Use core topic tokens (exclude c_count from strict denominator so phrasing shifts don't penalize coverage)
  const qTopicTokens = Array.from(new Set(tokenize(query)));
  const qTopicConcepts = Array.from(
    new Set(qTopicTokens.map((t) => toConceptToken(t)).filter((c) => c && c !== 'c_count'))
  );
  const qAllConcepts = Array.from(new Set(tokenizeConcepts(query)));
  const qHasCountIntent = qAllConcepts.includes('c_count');

  const qClean = canonicalizeText(query);
  if (qTopicConcepts.length === 0 && qClean.length < 2) return [];

  const isSpecificFactQuery = SPECIFIC_FACT_QUESTION_REGEX.test(query);

  const scored: ScoredMatch[] = [];

  for (const entry of entries) {
    const samplePhrases = Array.isArray(entry.sampleQuestions)
      ? entry.sampleQuestions.filter(Boolean)
      : [];
    const candidatePhrases = [entry.title, ...samplePhrases];
    const contentLower = canonicalizeText(entry.content);

    let exactTitleMatch = false;
    let bestPhraseSimilarity = 0;

    for (const phrase of candidatePhrases) {
      const pClean = canonicalizeText(phrase);
      if (!pClean) continue;
      if (qClean.length >= 4 && (pClean === qClean || (pClean.includes(qClean) && qClean.length >= pClean.length * 0.65))) {
        exactTitleMatch = true;
        bestPhraseSimilarity = Math.max(bestPhraseSimilarity, 0.96);
      } else {
        const sim = charTrigramDice(qClean, pClean);
        if (sim > bestPhraseSimilarity) bestPhraseSimilarity = sim;
      }
    }

    const entryTitleConcepts = new Set(tokenizeConcepts(entry.title));
    const entrySampleConcepts = new Set(samplePhrases.flatMap((p) => tokenizeConcepts(p)));
    const entryKeywordConcepts = new Set(entry.keywords.flatMap((k) => tokenizeConcepts(k)));
    const entryContentConcepts = new Set(tokenizeConcepts(`${entry.summary} ${entry.content}`));
    const entryAllConcepts = new Set([
      ...entryTitleConcepts,
      ...entrySampleConcepts,
      ...entryKeywordConcepts,
      ...entryContentConcepts,
    ]);

    let matchedCount = 0;
    let nonGenericMatches = 0;
    let score = 0;

    if (exactTitleMatch) {
      score += 8;
    }

    for (const qc of qTopicConcepts) {
      if (entryAllConcepts.has(qc)) {
        matchedCount += 1;
        const isGeneric = GENERIC_CONCEPT_IDS.has(qc);
        if (!isGeneric) nonGenericMatches += 1;
        let termScore = isGeneric ? 0.5 : 1.6;
        if (entryTitleConcepts.has(qc)) termScore += 1.4;
        else if (entrySampleConcepts.has(qc)) termScore += 1.2;
        else if (entryKeywordConcepts.has(qc)) termScore += 0.9;
        score += termScore;
      }
    }

    // Bonus if both query & entry share count intent ("কয়টি" <-> "সংখ্যা কত" <-> "koita")
    if (qHasCountIntent && entryAllConcepts.has('c_count')) {
      score += 0.8;
    }

    // Check best concept coverage against any single candidate phrase (title or sampleQuestion)
    let bestPhraseConceptCoverage = 0;
    if (qTopicConcepts.length > 0) {
      for (const phrase of candidatePhrases) {
        const pConcepts = new Set(tokenizeConcepts(phrase));
        if (pConcepts.size === 0) continue;
        let hit = 0;
        for (const qc of qTopicConcepts) {
          if (pConcepts.has(qc)) hit += 1;
        }
        const cov = hit / qTopicConcepts.length;
        // Also ensure we're not matching a tiny slice of a completely different topic phrase
        const nonCountPhraseLen = Array.from(pConcepts).filter((c) => c !== 'c_count').length;
        if (nonCountPhraseLen > 0) {
          const revCov = hit / nonCountPhraseLen;
          const harmonic = cov + revCov > 0 ? (2 * cov * revCov) / (cov + revCov) : 0;
          const blended = Math.max(cov * 0.75 + revCov * 0.25, harmonic);
          if (blended > bestPhraseConceptCoverage) bestPhraseConceptCoverage = blended;
        }
      }
    }

    // Trigram bonus for close paraphrases / typos / Banglish phrasing shifts
    if (bestPhraseSimilarity >= 0.52) {
      score += bestPhraseSimilarity * 3.5;
    }

    const baseCoverage = qTopicConcepts.length > 0 ? matchedCount / qTopicConcepts.length : 0;
    const coverage = Math.max(baseCoverage, bestPhraseConceptCoverage);

    // Strict relevance gate to prevent wrong/irrelevant starter answers
    if (exactTitleMatch) {
      scored.push({
        entry,
        score,
        coverage: Math.max(coverage, 0.92),
        exactTitleMatch,
        nonGenericMatches: Math.max(nonGenericMatches, 1),
        bestPhraseSimilarity,
      });
      continue;
    }

    // Allow high trigram match against title/sampleQuestion ONLY when core topic concepts don't clearly conflict
    // (prevents "বাংলাদেশের জনসংখ্যা কত?" from falsely matching "বাংলাদেশের জেলার সংখ্যা কত?")
    const trigramAllowed =
      bestPhraseSimilarity >= 0.88 ||
      (bestPhraseSimilarity >= 0.74 &&
        nonGenericMatches >= 1 &&
        (qTopicConcepts.length <= 1 || baseCoverage >= 0.65));

    if (trigramAllowed) {
      scored.push({
        entry,
        score: score + 2,
        coverage: Math.max(coverage, bestPhraseSimilarity),
        exactTitleMatch: false,
        nonGenericMatches,
        bestPhraseSimilarity,
      });
      continue;
    }

    if (matchedCount === 0 || nonGenericMatches === 0) continue;

    // For a single-word query, require it to be in title, sampleQuestion, or keyword (not buried inside content)
    if (qTopicConcepts.length === 1) {
      const qc = qTopicConcepts[0];
      if (
        (entryTitleConcepts.has(qc) ||
          entrySampleConcepts.has(qc) ||
          entryKeywordConcepts.has(qc)) &&
        !GENERIC_CONCEPT_IDS.has(qc)
      ) {
        scored.push({
          entry,
          score,
          coverage,
          exactTitleMatch,
          nonGenericMatches,
          bestPhraseSimilarity,
        });
      }
      continue;
    }

    // For multi-word questions, require high concept coverage OR strong paraphrase similarity
    const minCoverage = isSpecificFactQuery
      ? bestPhraseSimilarity >= 0.5
        ? 0.66
        : 0.75
      : entry.source === 'starter'
        ? 0.75
        : bestPhraseSimilarity >= 0.5
          ? 0.6
          : 0.66;

    // Guard against matching a single broad word (like "পানি" or "বাংলাদেশ") in a 2+ word query
    const requiresTwoOrStrongPhrase =
      qTopicConcepts.length >= 2 &&
      nonGenericMatches < 2 &&
      bestPhraseSimilarity < 0.62 &&
      baseCoverage < 1;

    if (!requiresTwoOrStrongPhrase && coverage >= minCoverage && score >= 3.2) {
      if (qClean.length >= 6 && contentLower.includes(qClean)) {
        score += 3;
      }
      scored.push({
        entry,
        score,
        coverage,
        exactTitleMatch,
        nonGenericMatches,
        bestPhraseSimilarity,
      });
    }
  }

  return scored.sort(
    (a, b) =>
      b.coverage - a.coverage ||
      b.bestPhraseSimilarity - a.bestPhraseSimilarity ||
      b.score - a.score
  );
}

// Detect explicit requests to deeply learn an entire subject for offline Q&A
// e.g. "esp32 বিষয়ে জতো তথ্য আছে সব শিখে রাখো আমি এটা থেকে তোমাকে যে কনো প্রশ্ন করব"
export function detectDeepLearnTopic(query: string): string | null {
  const q = query.trim();
  if (q.length < 6) return null;

  const bnPatterns = [
    /^(.{2,60}?)\s*(?:বিষয়ে|বিষয়ে|সম্পর্কে|নিয়ে|নিয়ে|উপর|উপরে|এর)\s+(?:যত|জতো|সব|সকল|বিস্তারিত|পুরো|সম্পূর্ণ|সম্পন্ন).*(?:শিখে\s*রাখ|জেনে\s*রাখ|সেভ\s*কর|মনে\s*রাখ|পড়ে\s*রাখ|পড়ে\s*রাখ|বুঝে\s*নাও|অর্জন\s*কর|অরজন\s*কর|শিখে\s*নাও|মাথায়\s*রাখ|মাথায়\s*রাখ)/i,
    /^(.{2,60}?)\s*(?:বিষয়ে|বিষয়ে|সম্পর্কে|নিয়ে|নিয়ে|এর)\s+(?:সব|সবকিছু|পুরোটা|বিস্তারিত|সম্পূর্ণ|জেনে|শিখে)\s*(?:রাখো|রাখুন|নাও|নিন|ফেলো|মাস্টার|শিখে|বুঝে)/i,
    /^(?:সব|সবকিছু|বিস্তারিত|সম্পূর্ণ|পুরোটা)\s+(?:শিখে\s*রাখো|জেনে\s*রাখো|বুঝে\s*নাও)\s+(.{2,60}?)(?:\s*(?:সম্পর্কে|বিষয়ে|বিষয়ে|নিয়ে|নিয়ে))?$/i,
  ];
  for (const rx of bnPatterns) {
    const m = q.match(rx);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/^(আমাকে|একটু|তুমি|প্লিজ)\s+/i, '')
        .replace(/\s+(এর|র|টা|টি)$/i, '')
        .trim();
      if (cleaned.length >= 2) return cleaned;
    }
  }

  const enPatterns = [
    /^(?:learn|study|memorize|remember)\s+(?:everything|all|all\s+details|full\s+details|in\s+detail)\s+about\s+(.{2,60}?)(?:\s+so\s+.*|\s+for\s+.*|[.!?]|$)/i,
    /^(?:learn|study)\s+(.{2,60}?)\s+(?:completely|thoroughly|in\s+detail|for\s+offline)/i,
  ];
  for (const rx of enPatterns) {
    const m = q.match(rx);
    if (m?.[1]) {
      const cleaned = m[1].replace(/[.!?]+$/g, '').trim();
      if (cleaned.length >= 2) return cleaned;
    }
  }
  return null;
}

const PRONOUN_REFERENCE_REGEX =
  /(^|\s)(এতে|এটার|এটা|এটি|ওতে|ওটার|ওটা|ওটি|তার|তাহার|এর|এগুলো|এগুলোর|সেটি|সেটা|সেগুলোতে|ওইটা|এইটা|এই\s+বোর্ডে|এই\s+চিপে|এই\s+ভাষায়|এই\s+ভাষায়|এই\s+বিষয়ে|এই\s+বিষয়ে|it|its|in\s+it|on\s+it|about\s+it|does\s+it|this|that|these|those)(\s|[?!।,.]|$)/i;

// Extract the most recently discussed subject/topic from conversation history or learned categories
export function extractActiveTopic(
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }> | undefined,
  entries: KnowledgeEntry[]
): string | null {
  if (!recentHistory || recentHistory.length === 0) return null;

  const knownCategories = Array.from(
    new Set(
      entries
        .filter((e) => e.category && e.category !== 'User Memory' && e.category !== 'General' && e.category !== 'Conversation' && e.category !== 'Learned Fact' && e.category !== 'Live Web')
        .map((e) => e.category.trim())
    )
  ).sort((a, b) => b.length - a.length);

  // Walk newest messages first
  for (let i = recentHistory.length - 1; i >= 0; i -= 1) {
    const text = recentHistory[i].text;
    if (!text) continue;
    const lower = text.toLowerCase();

    // 1. Prefer an exact match against a learned topic pack category (e.g. "ESP32", "Python", "Arduino")
    for (const cat of knownCategories) {
      if (cat.length >= 2 && lower.includes(cat.toLowerCase())) {
        return cat;
      }
    }

    // 2. Otherwise detect an explicit English/alphanumeric technical topic token (e.g. ESP32, DHT22, React)
    const techMatch = text.match(/\b([A-Za-z][A-Za-z0-9+#._-]{2,20})\b/g);
    if (techMatch) {
      const ignored = new Set([
        'the', 'and', 'for', 'with', 'you', 'your', 'that', 'this', 'have', 'from', 'are', 'was',
        'can', 'will', 'all', 'any', 'but', 'not', 'use', 'used', 'bornolocal', 'assistant', 'user',
        'wifi', 'bluetooth', 'general', 'note', 'code', 'how', 'what', 'why', 'when', 'where',
      ]);
      const found = techMatch.find((t) => !ignored.has(t.toLowerCase()));
      if (found) return found;
    }

    // 3. Or detect a topic name from deep-learn phrasing in history
    const deep = detectDeepLearnTopic(text);
    if (deep) return deep;
  }

  return null;
}

// Rewrite pronoun follow-ups like "এতে কতো টি পিন আছে" -> "ESP32 এতে কতো টি পিন আছে" for retrieval
export function resolveContextualQuery(
  query: string,
  recentHistory: Array<{ role: 'user' | 'assistant'; text: string }> | undefined,
  entries: KnowledgeEntry[]
): { resolvedQuery: string; activeTopic: string | null } {
  const trimmed = query.trim();
  const activeTopic = extractActiveTopic(recentHistory, entries);
  if (!activeTopic) return { resolvedQuery: trimmed, activeTopic: null };

  const alreadyMentionsTopic = trimmed.toLowerCase().includes(activeTopic.toLowerCase());
  const hasPronoun = PRONOUN_REFERENCE_REGEX.test(trimmed);

  // Also treat very short follow-up questions ("পিন কয়টা?", "ভোল্টেজ কত?") as referring to the active topic
  const isShortFollowUp =
    !alreadyMentionsTopic &&
    tokenize(trimmed).length <= 3 &&
    /(কয়|কয়|কত|কতো|কী|কি|কেমন|কখন|কোথায়|কোথায়|how|what|many|much|does|\?|।)/i.test(trimmed);

  if (!alreadyMentionsTopic && (hasPronoun || isShortFollowUp)) {
    return { resolvedQuery: `${activeTopic} ${trimmed}`, activeTopic };
  }
  return { resolvedQuery: trimmed, activeTopic };
}

type OfflineIntent = 'count' | 'spec' | 'code' | 'list' | 'warning' | 'how' | 'general';

function detectOfflineQuestionIntent(query: string): OfflineIntent {
  const q = query.trim();
  if (/(কোড|প্রোগ্রাম|স্ক্রিপ্ট|উদাহরণ|code|program|script|sketch|snippet|example)/i.test(q)) {
    return 'code';
  }
  if (/(সতর্কতা|ভুল|নষ্ট|পুড়ে|পুড়ে|জ্বলে|ঝুঁকি|সীমাবদ্ধতা|সমস্যা|ঝামেলা|বিপদ|নিরাপত্তা|রিস্টার্ট|আটকে|ঘটবে|কেন\s*হয়\s*না|কেন\s*হয়\s*না|warning|mistake|damage|limit|problem|troubleshoot|danger|conflict|restart|stuck|burn)/i.test(q)) {
    return 'warning';
  }
  if (/(কয়টি|কয়টি|কয়টা|কয়টা|কতটি|কতো\s*টি|কতগুলো|কতজন|সংখ্যা|মোট|how\s+many|count|total\s+number)/i.test(q)) {
    return 'count';
  }
  if (/(ভোল্ট|ভোল্টেজ|কারেন্ট|মেমোরি|র‍্যাম|রম|ফ্ল্যাশ|স্পিড|ক্লক|ফ্রিকোয়েন্সি|তাপমাত্রা|দাম|ওজন|আকার|কত|কতো|voltage|current|speed|clock|frequency|ram|flash|memory|size|temp)/i.test(q)) {
    return 'spec';
  }
  if (/(কী\s*কী|কি\s*কি|কোন\s*কোন|কী\s*ধরনের|কি\s*ধরনের|ধরন|প্রকার|ফিচার|বৈশিষ্ট্য|সুবিধা|ব্যবহার|তালিকা|লিস্ট|নামগুলো|types|kinds|features|uses|applications|list|variants)/i.test(q)) {
    return 'list';
  }
  if (/(কিভাবে|কীভাবে|কেন|কাজ\s*করে|ব্যাখ্যা|পদ্ধতি|how\s+|why\s+|explain|work)/i.test(q)) {
    return 'how';
  }
  return 'general';
}

interface ContentUnit {
  text: string;
  isCode: boolean;
  entryTitle: string;
  entryId: string;
  orderIdx: number;
}

// Split chapter prose/markdown into coherent factual units while keeping fenced code blocks intact
function splitContentIntoUnits(entry: KnowledgeEntry): ContentUnit[] {
  const units: ContentUnit[] = [];
  const raw = entry.content || '';
  const codeRegex = /```[\s\S]*?```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let orderIdx = 0;

  const pushTextChunk = (chunk: string) => {
    const normalized = chunk.replace(/([।.!?):])\s*-\s+(?=\S)/g, '$1\n- ');
    const lines = normalized.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.length < 4) continue;
      // Skip bare markdown headings that carry no fact on their own
      if (/^#{1,4}\s*[^:–-]{1,40}$/.test(line) && !/[০-৯0-9]/.test(line)) continue;
      // Split very long prose paragraphs into individual sentences so retrieval stays razor-sharp
      if (line.length > 260 && !/^[-*•\d.]/.test(line)) {
        const sentences = line
          .split(/(?<=[।.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 6);
        for (const s of sentences) {
          units.push({ text: s, isCode: false, entryTitle: entry.title, entryId: entry.id, orderIdx: orderIdx++ });
        }
      } else {
        units.push({ text: line, isCode: false, entryTitle: entry.title, entryId: entry.id, orderIdx: orderIdx++ });
      }
    }
  };

  while ((match = codeRegex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      pushTextChunk(raw.slice(lastIndex, match.index));
    }
    units.push({
      text: match[0],
      isCode: true,
      entryTitle: entry.title,
      entryId: entry.id,
      orderIdx: orderIdx++,
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    pushTextChunk(raw.slice(lastIndex));
  }
  return units;
}

// Multi-Chapter Offline Knowledge Synthesizer:
// Composes a fresh, tailored answer directly from ALL relevant learned chapters (NOT Q&A pairs!)
function synthesizeAnswerFromChapters(
  rawQuery: string,
  resolvedQuery: string,
  candidateEntries: KnowledgeEntry[],
  activeTopic: string | null,
  isBn: boolean
): { text: string; usedIds: string[] } {
  const uniqueEntries = candidateEntries.filter(
    (e, idx, arr) => arr.findIndex((x) => x.id === e.id) === idx
  );
  const topEntries = uniqueEntries.slice(0, 5);
  if (topEntries.length === 0) return { text: '', usedIds: [] };

  // Keep short user memory notes clean & untouched
  if (topEntries[0].source === 'user' && topEntries[0].content.length <= 260) {
    return { text: topEntries[0].content, usedIds: [topEntries[0].id] };
  }

  const intent = detectOfflineQuestionIntent(rawQuery);
  const topicConcepts = new Set(
    activeTopic ? tokenize(activeTopic).map((t) => toConceptToken(t)).filter(Boolean) : []
  );
  const focusConcepts = Array.from(
    new Set(
      tokenize(rawQuery)
        .map((t) => toConceptToken(t))
        .filter((c) => c && c !== 'c_count' && !topicConcepts.has(c))
    )
  );
  const allQueryConcepts = Array.from(
    new Set(
      tokenize(resolvedQuery)
        .map((t) => toConceptToken(t))
        .filter((c) => c && c !== 'c_count')
    )
  );

  // Score every factual unit across all relevant chapters
  const scored: Array<ContentUnit & { score: number; focusHits: number }> = [];
  for (let eIdx = 0; eIdx < topEntries.length; eIdx++) {
    const entry = topEntries[eIdx];
    const chapterBonus = Math.max(0, 1.2 - eIdx * 0.25);
    const titleConcepts = new Set(tokenizeConcepts(entry.title));
    const units = splitContentIntoUnits(entry);

    for (const u of units) {
      const uConcepts = new Set(tokenizeConcepts(u.text));
      let focusHits = 0;
      for (const fc of focusConcepts) {
        if (uConcepts.has(fc)) focusHits += 1;
      }
      let allHits = 0;
      for (const qc of allQueryConcepts) {
        if (uConcepts.has(qc)) allHits += 1;
      }
      // Also check raw literal substring matches for technical terms like GPIO34, ADC2, 3.3V, PWM, I2C
      const rawTechMatches = (
        rawQuery.match(/[A-Za-z0-9._+-]{2,}/g) ?? []
      ).filter((tok) => u.text.toLowerCase().includes(tok.toLowerCase())).length;

      let score = focusHits * 3.2 + allHits * 0.9 + rawTechMatches * 2.5 + chapterBonus;

      // Boost if chapter title itself matches the focus concept (e.g. "পিনআউট" or "কমিউনিকেশন প্রোটোকল")
      let titleHits = 0;
      for (const fc of focusConcepts) {
        if (titleConcepts.has(fc)) titleHits += 1;
      }
      if (titleHits > 0) score += titleHits * 1.4;

      const hasNumber = /[০-৯0-9]/.test(u.text);
      const hasUnit = /(?:v|volt|ভোল্ট|mhz|ghz|kb|mb|gb|ma|amp|°c|ডিগ্রি|ms|bit|bps|%|টি\b|টা\b)/i.test(
        u.text
      );

      // Intent-aware weighting
      if (intent === 'count' && hasNumber && (focusHits > 0 || allHits > 0)) {
        score += 2.6;
        if (/(মোট|সাধারণত|থাকে|রয়েছে|রয়েছে|total|has|have|টি|টা)/i.test(u.text)) score += 1.2;
      } else if (intent === 'spec' && (hasNumber || hasUnit) && (focusHits > 0 || rawTechMatches > 0)) {
        score += 2.4;
      } else if (intent === 'code' && u.isCode) {
        score += 8.0;
      } else if (
        intent === 'warning' &&
        /(সতর্ক|নষ্ট|ভুল|এড়িয়ে|এড়িয়ে|না\s*দেওয়া|না\s*দেওয়া|ক্ষতি|সংঘাত|সমস্যা|warning|avoid|never|damage|conflict|only|limit|3\.3v)/i.test(
          u.text
        )
      ) {
        score += 2.5;
      } else if (intent === 'how' && u.text.length >= 60) {
        score += 0.8;
      }

      // Include units that directly match focus concepts/tech terms, OR belong to a strongly title-matched chapter (for list/overview questions)
      const directMatch = focusConcepts.length === 0 || focusHits > 0 || rawTechMatches > 0;
      const chapterListMatch = intent === 'list' && titleHits > 0;
      const codeMatch = intent === 'code' && u.isCode;
      if (directMatch || chapterListMatch || codeMatch) {
        scored.push({ ...u, score, focusHits });
      }
    }
  }

  // Fallback to the top chapter's content if no specific focus units fired
  if (scored.length === 0) {
    const primary = topEntries[0];
    return {
      text: `**${primary.title}**\n\n${primary.content}`,
      usedIds: [primary.id],
    };
  }

  // Pick the sharpest, deduplicated facts tailored to intent
  const maxLines = intent === 'list' || intent === 'how' || intent === 'warning' ? 6 : intent === 'code' ? 4 : 4;
  scored.sort((a, b) => b.score - a.score || a.orderIdx - b.orderIdx);

  const bestScore = scored[0].score;
  const minScoreRatio = intent === 'list' || intent === 'how' ? 0.32 : 0.45;
  const filteredScored =
    focusConcepts.length > 0 && bestScore >= 4.0
      ? scored.filter((s, idx) => idx === 0 || s.score >= bestScore * minScoreRatio || (intent === 'code' && s.isCode))
      : scored;

  const selected: typeof scored = [];
  const seenCanon = new Set<string>();
  for (const item of filteredScored) {
    const key = canonicalizeText(item.text).slice(0, 70);
    if (seenCanon.has(key)) continue;
    seenCanon.add(key);
    selected.push(item);
    if (selected.length >= maxLines) break;
  }

  // Preserve logical reading order within the same chapter
  const primaryId = selected[0].entryId;
  const usedIds = Array.from(new Set(selected.map((s) => s.entryId)));
  const ordered = [
    ...selected.filter((s) => s.entryId === primaryId).sort((a, b) => a.orderIdx - b.orderIdx),
    ...selected.filter((s) => s.entryId !== primaryId),
  ];

  // Compose natural response text (strip redundant bullet markers before re-formatting cleanly)
  const formatLine = (u: ContentUnit) => {
    if (u.isCode) return u.text;
    const clean = u.text.replace(/^[-*•]\s+/, '').trim();
    return ordered.length === 1 ? clean : `- ${clean}`;
  };

  const body = ordered.map(formatLine).join('\n');
  const topicLabel = activeTopic || topEntries[0].category;
  const useBnHeader = isBn || topEntries[0].language === 'bn';
  const header =
    ordered.length === 1
      ? body
      : useBnHeader
        ? `${topicLabel && topicLabel !== 'General' && topicLabel !== 'Online Learned' ? `**${topicLabel}** সম্পর্কে শেখা তথ্য অনুযায়ী:\n\n` : ''}${body}`
        : `${topicLabel && topicLabel !== 'General' && topicLabel !== 'Online Learned' ? `From what I learned about **${topicLabel}**:\n\n` : ''}${body}`;

  return { text: header, usedIds };
}

export async function processLocalQuery(
  query: string,
  entries: KnowledgeEntry[],
  options: {
    preferChromeBuiltInAI: boolean;
    isOnlineHybrid?: boolean;
    recentHistory?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }
): Promise<LocalEngineReply> {
  const start = performance.now();
  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();
  const isBn = hasBengali(trimmed);

  const finish = (partial: Omit<LocalEngineReply, 'latencyMs'>): LocalEngineReply => ({
    ...partial,
    latencyMs: Math.max(1, Math.round(performance.now() - start)),
  });

  // 1. Teach-in-chat intent ("মনে রাখো ...", "শিখে নাও ...", "remember that ...")
  const teachMatchBn = trimmed.match(/^(?:মনে রাখো|মনে রাখুন|শিখে নাও|জেনে রাখো|সেভ করো)[:\s,-]*(.+)$/i);
  const teachMatchEn = trimmed.match(/^(?:remember that|remember|teach me|teach|learn this)[:\s,-]*(.+)$/i);
  const teachFact = teachMatchBn?.[1]?.trim() || teachMatchEn?.[1]?.trim();
  if (teachFact && teachFact.length >= 3) {
    const titleSnippet =
      teachFact.length > 52 ? `${teachFact.slice(0, 52).trim()}...` : teachFact;
    const newEntry: KnowledgeEntry = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: isBn ? `ব্যক্তিগত নোট: ${titleSnippet}` : `Personal Note: ${titleSnippet}`,
      summary: teachFact,
      content: teachFact,
      keywords: Array.from(new Set(tokenize(teachFact))).slice(0, 12),
      category: 'User Memory',
      source: 'user',
      language: isBn ? 'bn' : 'en',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveKnowledgeEntry(newEntry);
    return finish({
      text: isBn
        ? `মনে রাখলাম: “${teachFact}” — প্রয়োজনে অফলাইন থাকলেও এটা মনে করতে পারব।`
        : `Got it, I'll remember that: "${teachFact}" — even when offline.`,
      origin: 'local-memory',
      matchedEntries: [{ id: newEntry.id, title: newEntry.title, score: 10, source: 'user' }],
      learnedEntry: newEntry,
    });
  }

  // 2. Date & time intent (100% offline local clock)
  const isTimeQuery =
    /(কয়টা বাজে|কয়টা বাজে|সময় কত|সময় কত|এখন সময়|এখন সময়|what time|current time)/i.test(trimmed);
  const isDateQuery =
    /(আজকের তারিখ|আজ কি বার|আজ কী বার|আজ কত তারিখ|today'?s date|what day is it|current date)/i.test(
      trimmed
    );
  if (isTimeQuery || isDateQuery) {
    const now = new Date();
    const locale = isBn ? 'bn-BD' : 'en-US';
    const dateStr = now.toLocaleDateString(locale, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const timeStr = now.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
    });
    return finish({
      text: isBn
        ? `আপনার ডিভাইসের সময় অনুযায়ী আজ ${dateStr}, এবং এখন সময় ${timeStr}।`
        : `According to your local device clock, today is ${dateStr}, and the time is ${timeStr}.`,
      origin: 'local-system',
      matchedEntries: [],
    });
  }

  // 3. Safe local math evaluator
  const mathRes = tryEvaluateMath(trimmed);
  if (mathRes) {
    const formatted = Number.isInteger(mathRes.result)
      ? mathRes.result.toString()
      : mathRes.result.toFixed(4).replace(/\.?0+$/, '');
    return finish({
      text: isBn
        ? `${mathRes.expr} এর ফলাফল হলো **${formatted}**।`
        : `The result of ${mathRes.expr} is **${formatted}**.`,
      origin: 'local-math',
      matchedEntries: [],
    });
  }

  // 4. Memory recall / inventory query
  if (
    /(আমি কি শিখিয়েছিলাম|আমি কী শিখিয়েছিলাম|তোমার মেমোরিতে কী আছে|কী কী জানো|কি কি জানো|what did i teach|list memory)/i.test(
      trimmed
    )
  ) {
    const userAndOnline = entries.filter(
      (e) => e.source === 'user' || e.source === 'online' || e.source === 'document'
    );
    if (userAndOnline.length === 0) {
      return finish({
        text: isBn
          ? `আমার ডিভাইসে এখন ${entries.length}টি মৌলিক জ্ঞান এন্ট্রি আছে। আপনি “মনে রাখো ...” বলে আমাকে নতুন কিছু শেখাতে পারেন।`
          : `I currently have ${entries.length} starter knowledge entries on this device. Say "Remember that ..." to teach me something new.`,
        origin: 'local-memory',
        matchedEntries: [],
      });
    }
    const listText = userAndOnline
      .slice(0, 8)
      .map(
        (e, i) =>
          `${i + 1}. ${e.title} (${
            e.source === 'online'
              ? 'অনলাইন থেকে শেখা'
              : e.source === 'document'
                ? 'ডকুমেন্ট'
                : 'আপনার শেখানো'
          })`
      )
      .join('\n');
    return finish({
      text: isBn
        ? `আপনার ডিভাইসে মোট ${entries.length}টি জ্ঞান সংরক্ষিত আছে। এর মধ্যে আপনার শেখানো বা অনলাইন থেকে সংগৃহীত বিষয়:\n\n${listText}`
        : `There are ${entries.length} knowledge entries saved locally. Recent taught or learned topics:\n\n${listText}`,
      origin: 'local-memory',
      matchedEntries: userAndOnline.slice(0, 5).map((e) => ({
        id: e.id,
        title: e.title,
        score: 5,
        source: e.source,
      })),
    });
  }

  // 5. Greetings & identity
  if (
    /^(হ্যালো|হাই|সালাম|আসসালামু আলাইকুম|নমস্কার|কেমন আছো|কেমন আছেন|hello|hi|hey|good morning|good evening|how are you|thanks|thank you|ধন্যবাদ)[!?.। ]*$/i.test(
      trimmed
    )
  ) {
    if (/ধন্যবাদ|thanks|thank you/i.test(lower)) {
      return finish({
        text: isBn ? 'স্বাগতম! আর কিছু জানতে চাইলে বলুন।' : "You're welcome! Let me know if you need anything else.",
        origin: 'local-system',
        matchedEntries: [],
      });
    }
    return finish({
      text: isBn
        ? 'হ্যালো! আমি BornoLocal AI। বলুন, কীভাবে সাহায্য করতে পারি?'
        : "Hello! I'm BornoLocal AI. How can I help you?",
      origin: 'local-system',
      matchedEntries: [],
    });
  }

  if (/^(তুমি কে|আপনি কে|তোমার নাম কি|তোমার নাম কী|who are you|what is your name)[!?.। ]*$/i.test(trimmed)) {
    return finish({
      text: isBn
        ? 'আমি BornoLocal AI — আপনার ভয়েস-কন্ট্রোলড লোকাল ও অনলাইন লার্নিং সহকারী। আপনার শেখানো তথ্য আমি ডিভাইসে সংরক্ষণ করি, এবং প্রয়োজনে অনলাইন থেকে নতুন উত্তর শিখে রাখি।'
        : 'I am BornoLocal AI, your voice-controlled local and online learning assistant. I store taught knowledge on your device and learn new topics online when needed.',
      origin: 'local-system',
      matchedEntries: [],
    });
  }

  // 6. Context-Aware Multi-Chapter Local Knowledge Search & Synthesis
  // Resolve pronouns like "এতে কতো টি পিন আছে" -> "ESP32 এতে কতো টি পিন আছে" using recent chat topic!
  const { resolvedQuery, activeTopic } = resolveContextualQuery(
    trimmed,
    options.recentHistory,
    entries
  );
  const ranked = scoreKnowledgeEntries(resolvedQuery, entries);
  const directRanked =
    resolvedQuery !== trimmed ? scoreKnowledgeEntries(trimmed, entries) : [];

  // ALSO pull ALL chapters belonging to the active learned topic pack so arbitrary questions
  // (even when phrased differently from any chapter title!) synthesize accurately across the whole book!
  const activeTopicChapters = activeTopic
    ? entries.filter(
        (e) =>
          e.category.toLowerCase() === activeTopic.toLowerCase() &&
          (e.source === 'online' || e.source === 'document')
      )
    : [];

  // Check if the query's focus terms appear anywhere inside the active topic's chapter text!
  const rawFocusConcepts = Array.from(
    new Set(
      tokenize(trimmed)
        .map((t) => toConceptToken(t))
        .filter((c) => c && c !== 'c_count')
    )
  );
  const topicTextScored = activeTopicChapters
    .map((entry) => {
      const eConcepts = new Set(
        tokenizeConcepts(`${entry.title} ${entry.summary} ${entry.keywords.join(' ')} ${entry.content}`)
      );
      let hits = 0;
      for (const fc of rawFocusConcepts) {
        if (eConcepts.has(fc)) hits += 1;
      }
      const techHits = (trimmed.match(/[A-Za-z0-9._+-]{2,}/g) ?? []).filter((tok) =>
        entry.content.toLowerCase().includes(tok.toLowerCase())
      ).length;
      return {
        entry,
        score: hits * 2.4 + techHits * 2.8,
        coverage: rawFocusConcepts.length > 0 ? Math.min(1, (hits + techHits) / rawFocusConcepts.length) : 0,
        exactTitleMatch: false,
        nonGenericMatches: hits + techHits,
        bestPhraseSimilarity: 0,
      };
    })
    .filter((x) => x.nonGenericMatches >= 1)
    .sort((a, b) => b.score - a.score);

  const mergedMap = new Map<string, ScoredMatch>();
  for (const h of [...ranked, ...directRanked, ...topicTextScored]) {
    const prev = mergedMap.get(h.entry.id);
    if (!prev || h.score > prev.score) mergedMap.set(h.entry.id, h);
  }
  const mergedRanked = Array.from(mergedMap.values()).sort(
    (a, b) =>
      b.coverage - a.coverage ||
      b.bestPhraseSimilarity - a.bestPhraseSimilarity ||
      b.score - a.score
  );

  // When online in Hybrid mode, serve a local answer only if truly high-confidence
  const best = mergedRanked[0];
  const isLive = isTimeSensitiveQuery(trimmed);
  const matchesActiveTopicPack =
    Boolean(activeTopic) &&
    best &&
    best.entry.category.toLowerCase() === activeTopic!.toLowerCase() &&
    best.nonGenericMatches >= 1;

  const isStrongMatch =
    best &&
    !(options.isOnlineHybrid && isLive) &&
    (options.isOnlineHybrid
      ? best.exactTitleMatch ||
        best.bestPhraseSimilarity >= 0.72 ||
        ((best.entry.source === 'user' || best.entry.source === 'document') &&
          best.coverage >= 0.72 &&
          best.nonGenericMatches >= 1) ||
        (best.entry.source === 'online' &&
          (best.coverage >= 0.72 ||
            (best.coverage >= 0.64 && best.bestPhraseSimilarity >= 0.52) ||
            (matchesActiveTopicPack && best.coverage >= 0.55))) ||
        (best.entry.id === 'starter-about-bornolocal' && /bornolocal|বর্ণলোকাল/i.test(trimmed))
      : ((best.coverage >= 0.55 || best.bestPhraseSimilarity >= 0.68) && best.score >= 2.8) ||
        (matchesActiveTopicPack && best.nonGenericMatches >= 1));

  if (best && isStrongMatch) {
    // Prioritize top matching chapters from the same subject for coherent cross-chapter synthesis
    const synthesisPool = matchesActiveTopicPack
      ? [
          ...mergedRanked
            .filter((h) => h.entry.category.toLowerCase() === activeTopic!.toLowerCase())
            .map((h) => h.entry),
        ]
      : mergedRanked.map((h) => h.entry);

    // Optional Chrome Built-in Gemini Nano real on-device neural generation!
    if (options.preferChromeBuiltInAI && (await detectChromeBuiltInAI())) {
      const nanoText = await tryChromeBuiltInSynthesize(
        resolvedQuery,
        synthesisPool.slice(0, 3),
        isBn
      );
      if (nanoText) {
        const nanoRefs: MatchedEntryRef[] = synthesisPool.slice(0, 3).map((e) => ({
          id: e.id,
          title: e.title,
          score: 10,
          source: e.source,
        }));
        return finish({
          text: nanoText,
          origin: 'local-nano',
          matchedEntries: nanoRefs,
          matchedEntry: best.entry,
        });
      }
    }

    const synthesized = synthesizeAnswerFromChapters(
      trimmed,
      resolvedQuery,
      synthesisPool,
      activeTopic,
      isBn
    );
    const matchedRefs: MatchedEntryRef[] = mergedRanked
      .filter((h) => synthesized.usedIds.includes(h.entry.id))
      .slice(0, 3)
      .map((h) => ({
        id: h.entry.id,
        title: h.entry.title,
        score: Number(h.score.toFixed(2)),
        source: h.entry.source,
      }));

    return finish({
      text: synthesized.text,
      origin: 'local-brain',
      matchedEntries: matchedRefs.length > 0 ? matchedRefs : [{
        id: best.entry.id,
        title: best.entry.title,
        score: Number(best.score.toFixed(2)),
        source: best.entry.source,
      }],
      matchedEntry: best.entry,
    });
  }

  // 7. Unknown locally -> clear honest message for offline vs reconnect queue
  const unknownLabel = activeTopic && resolvedQuery !== trimmed ? `${trimmed} (${activeTopic})` : trimmed;
  return finish({
    text: isBn
      ? `আমি এখন অফলাইনে থাকায় “${unknownLabel}” সম্পর্কে আমার লোকাল মেমোরিতে নির্ভুল তথ্য খুঁজে পাইনি। অনলাইনে এসে “${activeTopic || trimmed} সম্পর্কে সব শিখে রাখো” বললে আমি পুরো বিষয়টি বিস্তারিত অফলাইনে সেভ করে নেব!`
      : `I'm currently offline and couldn't find an exact answer for "${unknownLabel}" in local memory. When back online, say "learn everything about ${activeTopic || trimmed}" and I'll save a complete offline pack for you.`,
    origin: 'unknown-offline',
    matchedEntries: [],
    suggestedLearnQuery: resolvedQuery,
  });
}

export function getRelevantLocalContext(
  query: string,
  entries: KnowledgeEntry[],
  limit = 4
): Array<{ title: string; content: string; source: string }> {
  const userEntries = entries.filter((e) => e.source === 'user' || e.source === 'document');
  const qConcepts = new Set(tokenizeConcepts(query));
  const scored = entries.map((entry) => {
    const samples = Array.isArray(entry.sampleQuestions) ? entry.sampleQuestions.join(' ') : '';
    const entryConcepts = new Set(
      tokenizeConcepts(`${entry.title} ${samples} ${entry.keywords.join(' ')} ${entry.content}`)
    );
    let overlap = 0;
    for (const qc of qConcepts) {
      if (entryConcepts.has(qc)) overlap += 1;
    }
    const isPersonal = entry.source === 'user' ? 1.5 : entry.source === 'document' ? 1.0 : 0;
    return { entry, score: overlap + isPersonal * 0.6 };
  });

  // Always include personal memory if user asks about "আমি/আমার/remembered/taught"
  const asksAboutSelf =
    /(আমার|আমি|মনে আছে|শিখিয়েছিলাম|শিখিয়েছিলাম|নোট|my |me |remember|i told|i taught)/i.test(query);

  const top = scored
    .filter((s) => s.score >= (asksAboutSelf ? 0.5 : 1.0))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => ({
      title: s.entry.title,
      content: s.entry.content,
      source: s.entry.source,
    }));

  if (asksAboutSelf && top.length < limit) {
    for (const ue of userEntries.slice(0, limit - top.length)) {
      if (!top.some((t) => t.title === ue.title)) {
        top.push({ title: ue.title, content: ue.content, source: ue.source });
      }
    }
  }

  return top;
}

// Always surface saved personal facts about the user (deduped by topicKey, newest first)
export function getUserMemoryProfile(
  entries: KnowledgeEntry[],
  limit = 10
): Array<{ title: string; content: string; source: string }> {
  const seenKeys = new Set<string>();
  const sorted = entries
    .filter((e) => e.source === 'user')
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const result: Array<{ title: string; content: string; source: string }> = [];
  for (const e of sorted) {
    const key = e.topicKey || e.id;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    result.push({ title: e.title, content: e.content, source: e.source });
    if (result.length >= limit) break;
  }
  return result;
}

// Hybrid RAG context combining Bengali/Banglish concept overlap + active topic pack + real vector cosine similarity
export function getSmartHybridContext(
  query: string,
  entries: KnowledgeEntry[],
  queryEmbedding?: number[],
  limit = 8,
  activeTopic?: string | null
): { items: Array<{ title: string; content: string; source: string }>; refs: MatchedEntryRef[] } {
  const qConcepts = new Set(tokenizeConcepts(query));
  const candidates = entries.filter((e) => e.source !== 'user' && e.source !== 'starter');
  const activeLower = activeTopic ? activeTopic.trim().toLowerCase() : '';

  const scored = candidates.map((entry) => {
    const samples = Array.isArray(entry.sampleQuestions) ? entry.sampleQuestions.join(' ') : '';
    const entryConcepts = new Set(
      tokenizeConcepts(`${entry.title} ${samples} ${entry.keywords.join(' ')} ${entry.content}`)
    );
    let overlap = 0;
    for (const qc of qConcepts) {
      if (entryConcepts.has(qc)) overlap += 1;
    }
    const sim =
      queryEmbedding &&
      Array.isArray(entry.embedding) &&
      entry.embedding.length === queryEmbedding.length
        ? cosineSimilarity(queryEmbedding, entry.embedding)
        : 0;
    const isActiveTopic =
      Boolean(activeLower) &&
      (entry.category?.toLowerCase() === activeLower ||
        entry.title?.toLowerCase().includes(activeLower));
    const topicBoost = isActiveTopic ? 1.8 : 0;
    const score = overlap * 1.1 + (sim >= 0.60 ? sim * 6.5 : 0) + topicBoost;
    return { entry, overlap, sim, isActiveTopic, score };
  });

  const top = scored
    .filter((s) => s.overlap >= 1 || s.sim >= 0.66 || s.isActiveTopic)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return {
    items: top.map((t) => ({
      title: t.entry.title,
      content: t.entry.content,
      source: t.entry.source,
    })),
    refs: top.slice(0, 3).map((t) => ({
      id: t.entry.id,
      title: t.entry.title,
      score: Number(t.score.toFixed(2)),
      source: t.entry.source,
    })),
  };
}

export function chunkDocumentToEntries(fileName: string, rawText: string): KnowledgeEntry[] {
  const clean = rawText.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if ((buffer + '\n\n' + para).length > 650 && buffer.length > 0) {
      chunks.push(buffer.trim());
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());

  const now = Date.now();
  return chunks.map((chunk, idx) => {
    const firstLine = chunk.split('\n')[0].replace(/^#+\s*/, '').slice(0, 64);
    const title =
      chunks.length > 1
        ? `${fileName} (${idx + 1}/${chunks.length}): ${firstLine}`
        : `${fileName}: ${firstLine}`;
    const tokens = Array.from(new Set(tokenize(`${fileName} ${chunk}`))).slice(0, 14);
    return {
      id: `doc-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      summary: chunk.slice(0, 160),
      content: chunk,
      keywords: tokens,
      category: 'Local Document',
      source: 'document',
      language: hasBengali(chunk) ? 'bn' : 'en',
      createdAt: now,
      updatedAt: now,
    };
  });
}
