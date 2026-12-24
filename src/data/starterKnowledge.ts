import { KnowledgeEntry } from '../types/ai';

const now = Date.now();

export const STARTER_KNOWLEDGE: KnowledgeEntry[] = [
  {
    id: 'starter-about-bornolocal',
    title: 'BornoLocal AI কীভাবে কাজ করে (How BornoLocal AI Works)',
    summary: 'লোকাল ডিভাইসে অফলাইন জ্ঞান ভাণ্ডার ও প্রয়োজনে অনলাইন থেকে শেখার হাইব্রিড সিস্টেম।',
    content:
      'BornoLocal AI আপনার ডিভাইসের ব্রাউজারে IndexedDB এবং PWA সার্ভিস ওয়ার্কারের মাধ্যমে সম্পূর্ণ অফলাইনে চলে। আপনি যখন কোনো প্রশ্ন করেন, প্রথমে এটি আপনার লোকাল মেমোরি, গণিত ও যুক্তি ইঞ্জিন থেকে উত্তর খোঁজে। উত্তর জানা না থাকলে এবং ইন্টারনেট চালু থাকলে এটি অনলাইনে গিয়ে নতুন তথ্য শেখে এবং আপনার ডিভাইসে স্থায়ীভাবে সংরক্ষণ করে রাখে—যাতে পরবর্তীতে ইন্টারনেট ছাড়াও সেই উত্তর দিতে পারে।',
    keywords: ['bornolocal', 'offline', 'ai', 'অফলাইন', 'কিভাবে', 'কাজ', 'লোকাল', 'ডিভাইস', 'অনলাইন', 'শেখা'],
    category: 'System',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-bangladesh-basics',
    title: 'বাংলাদেশ: মৌলিক তথ্য (Bangladesh Overview)',
    summary: 'বাংলাদেশের রাজধানী, ভাষা, স্বাধীনতা এবং ভূগোল সম্পর্কিত মৌলিক তথ্য।',
    content:
      'বাংলাদেশ দক্ষিণ এশিয়ার একটি স্বাধীন সার্বভৌম রাষ্ট্র। এর রাজধানী ঢাকা এবং রাষ্ট্রভাষা বাংলা। ১৯৭১ সালের ২৬ মার্চ স্বাধীনতা ঘোষণার পর ১৬ ডিসেম্বর মহান মুক্তিযুদ্ধে বিজয়ের মাধ্যমে বাংলাদেশ স্বাধীন হয়। দেশের প্রধান নদীগুলোর মধ্যে পদ্মা, মেঘনা, যমুনা ও ব্রহ্মপুত্র অন্যতম। বাংলাদেশের মুদ্রার নাম টাকা (BDT)।',
    keywords: ['বাংলাদেশ', 'bangladesh', 'ঢাকা', 'dhaka', 'মুক্তিযুদ্ধ', 'স্বাধীনতা', '১৯৭১', 'টাকা', 'নদী', 'পদ্মা'],
    category: 'General Knowledge',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-python-basics',
    title: 'পাইথন প্রোগ্রামিং: ভেরিয়েবল ও লুপ (Python Basics)',
    summary: 'পাইথনে লুপ, ফাংশন এবং সাধারণ সিনট্যাক্স লেখার নিয়ম।',
    content:
      'পাইথন (Python) একটি সহজ ও শক্তিশালী প্রোগ্রামিং ভাষা। পাইথনে for লুপ লেখার উদাহরণ:\n`for i in range(5): print(i)`\nফাংশন তৈরি করতে `def` কিওয়ার্ড ব্যবহার হয়: `def greet(name): return "Hello " + name`। পাইথন ডেটা সায়েন্স, AI এবং ওয়েব ডেভেলপমেন্টে ব্যাপকভাবে ব্যবহৃত হয়।',
    keywords: ['python', 'পাইথন', 'লুপ', 'loop', 'ফাংশন', 'function', 'কোড', 'প্রোগ্রামিং', 'coding'],
    category: 'Programming',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-javascript-basics',
    title: 'জাভাস্ক্রিপ্ট ও অ্যাসিঙ্ক ফাংশন (JavaScript Basics)',
    summary: 'জাভাস্ক্রিপ্ট অ্যারে, ফাংশন ও async/await ব্যবহারের নিয়ম।',
    content:
      'জাভাস্ক্রিপ্ট (JavaScript) ওয়েব ব্রাউজার ও Node.js-এ চলে। আধুনিক JS-এ ভেরিয়েবল ডিক্লেয়ার করতে `const` এবং `let` ব্যবহার করা হয়। অ্যাসিঙ্ক্রোনাস কাজের জন্য `async function fetchData() { const res = await fetch(url); return await res.json(); }` ব্যবহার করা হয়।',
    keywords: ['javascript', 'js', 'জাভাস্ক্রিপ্ট', 'async', 'await', 'const', 'let', 'ওয়েব', 'web'],
    category: 'Programming',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-solar-system',
    title: 'সৌরজগৎ ও গ্রহসমূহ (The Solar System)',
    summary: 'সূর্য ও সৌরজগতের ৮টি গ্রহের ক্রম এবং বৈশিষ্ট্য।',
    content:
      'আমাদের সৌরজগতে সূর্যকে কেন্দ্র করে ৮টি গ্রহ ঘুরছে। সূর্য থেকে দূরত্বের ক্রম অনুসারে গ্রহগুলো হলো: ১. বুধ (Mercury), ২. শুক্র (Venus), ৩. পৃথিবী (Earth), ৪. মঙ্গল (Mars), ৫. বৃহস্পতি (Jupiter - সবচেয়ে বড়), ৬. শনি (Saturn), ৭. ইউরেনাস (Uranus) এবং ৮. নেপচুন (Neptune)। পৃথিবীর একমাত্র প্রাকৃতিক উপগ্রহ হলো চাঁদ।',
    keywords: ['সৌরজগৎ', 'solar', 'planet', 'গ্রহ', 'সূর্য', 'পৃথিবী', 'মঙ্গল', 'বৃহস্পতি', 'চাঁদ', 'বিজ্ঞান'],
    category: 'Science',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-photosynthesis',
    title: 'সালোকসংশ্লেষণ প্রক্রিয়া (Photosynthesis)',
    summary: 'উদ্ভিদ কীভাবে সূর্যের আলো ব্যবহার করে খাদ্য তৈরি করে।',
    content:
      'সালোকসংশ্লেষণ (Photosynthesis) হলো যে জৈব-রাসায়নিক প্রক্রিয়ায় সবুজ উদ্ভিদ সূর্যালোক, পানি (H₂O) এবং বাতাসের কার্বন ডাই-অক্সাইড (CO₂) ব্যবহার করে ক্লোরোফিলের সাহায্যে গ্লুকোজ (খাদ্য) তৈরি করে এবং উপজাত হিসেবে অক্সিজেন (O₂) ত্যাগ করে। সমীকরণ: 6CO₂ + 6H₂O + আলোকশক্তি → C₆H₁₂O₆ + 6O₂।',
    keywords: ['সালোকসংশ্লেষণ', 'photosynthesis', 'উদ্ভিদ', 'অক্সিজেন', 'ক্লোরোফিল', 'কার্বন', 'বিজ্ঞান', 'জীববিজ্ঞান'],
    category: 'Science',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-human-health',
    title: 'সুস্থ থাকার দৈনন্দিন অভ্যাস (Daily Health & Hydration)',
    summary: 'পানি পান, ঘুম এবং সুষম খাদ্যের প্রাথমিক নির্দেশিকা।',
    content:
      'একজন প্রাপ্তবয়স্ক মানুষের প্রতিদিন গড়ে ২.৫ থেকে ৩ লিটার বিশুদ্ধ পানি পান করা উচিত। সুস্থ থাকতে প্রতিদিন ৭-৮ ঘণ্টা নিরবচ্ছিন্ন ঘুম, অন্তত ৩০ মিনিট হাঁটা বা হালকা ব্যায়াম এবং শাকসবজি, ফলমূল ও প্রোটিনযুক্ত সুষম খাবার খাওয়া প্রয়োজন।',
    keywords: ['স্বাস্থ্য', 'health', 'পানি', 'water', 'ঘুম', 'sleep', 'ব্যায়াম', 'খাবার', 'সুস্থ'],
    category: 'Health',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'starter-ai-concepts',
    title: 'কৃত্রিম বুদ্ধিমত্তা ও অফলাইন LLM ধারণা (AI & Local Models)',
    summary: 'AI, মেশিন লার্নিং এবং লোকাল RAG কীভাবে কাজ করে।',
    content:
      'কৃত্রিম বুদ্ধিমত্তা (AI) হলো এমন প্রযুক্তি যা মানুষের মতো ভাষা বোঝা, প্যাটার্ন চেনা এবং সমস্যার সমাধান করতে পারে। লোকাল ডিভাইসে AI চালানোর দুটি জনপ্রিয় উপায় আছে: ১) RAG (Retrieval-Augmented Generation) যেখানে আপনার ডিভাইসের IndexedDB জ্ঞান ভাণ্ডার থেকে প্রাসঙ্গিক তথ্য খুঁজে উত্তর দেওয়া হয়, এবং ২) ছোট কোয়ান্টাইজড লোকাল মডেল (যেমন ব্রাউজার বিল্ট-ইন Nano বা Ollama)।',
    keywords: ['ai', 'artificial intelligence', 'কৃত্রিম বুদ্ধিমত্তা', 'rag', 'llm', 'মেশিন লার্নিং', 'ollama', 'model'],
    category: 'Technology',
    source: 'starter',
    language: 'bilingual',
    createdAt: now,
    updatedAt: now,
  },
];
