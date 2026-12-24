import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function hasBengali(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

interface CitationItem {
  title?: string;
  url: string;
}

interface HistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface LocalContextItem {
  title: string;
  content: string;
  source: string;
}

interface LiveContextResult {
  contextText: string;
  citations: CitationItem[];
  usedLiveWeb: boolean;
  sourcesSummary: string[];
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('rate limit');
}

function isFallbackableError(err: unknown): boolean {
  if (isQuotaError(err)) return true;
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('timeout')
  );
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function stripHtml(html: string): string {
  return decodeXmlEntities(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function weatherCodeToBengali(code: number): string {
  const map: Record<number, string> = {
    0: 'পরিষ্কার আকাশ',
    1: 'প্রায় পরিষ্কার',
    2: 'আংশিক মেঘলা',
    3: 'মেঘলা আকাশ',
    45: 'কুয়াশাচ্ছন্ন',
    48: 'ঘন কুয়াশা',
    51: 'হালকা গুঁড়ি বৃষ্টি',
    53: 'মাঝারি গুঁড়ি বৃষ্টি',
    55: 'ভারী গুঁড়ি বৃষ্টি',
    61: 'হালকা বৃষ্টি',
    63: 'মাঝারি বৃষ্টি',
    65: 'ভারী বৃষ্টি',
    71: 'হালকা তুষারপাত',
    80: 'হালকা ঝড়ো বৃষ্টি',
    81: 'মাঝারি ঝড়ো বৃষ্টি',
    82: 'ভারী ঝড়ো বৃষ্টি',
    95: 'বজ্রসহ বৃষ্টি',
    96: 'শিলাবৃষ্টি ও বজ্রপাত',
  };
  return map[code] ?? 'পরিবর্তনশীল আবহাওয়া';
}

function detectWeatherIntent(query: string): { isWeather: boolean; cityHint: string } {
  const isWeather =
    /(আবহাওয়া|আবহাওয়া|বৃষ্টি|তাপমাত্রা|গরম|ঠান্ডা|শীত|রোদ|মেঘ|ঝড়|ঝড়|weather|temperature|rain|forecast|humidity)/i.test(
      query
    );
  if (!isWeather) return { isWeather: false, cityHint: '' };

  // Known Bangladesh & global city aliases for instant geocoding
  const cityMap: Array<[RegExp, string]> = [
    [/(ঢাকা|dhaka)/i, 'Dhaka'],
    [/(চট্টগ্রাম|চিটাগং|chattogram|chittagong)/i, 'Chittagong'],
    [/(সিলেট|sylhet)/i, 'Sylhet'],
    [/(রাজশাহী|rajshahi)/i, 'Rajshahi'],
    [/(খুলনা|khulna)/i, 'Khulna'],
    [/(বরিশাল|barishal|barisal)/i, 'Barisal'],
    [/(রংপুর|rangpur)/i, 'Rangpur'],
    [/(ময়মনসিংহ|ময়মনসিংহ|mymensingh)/i, 'Mymensingh'],
    [/(কুমিল্লা|cumilla|comilla)/i, 'Comilla'],
    [/(কক্সবাজার|cox'?s?\s*bazar)/i, "Cox's Bazar"],
    [/(কলকাতা|kolkata|calcutta)/i, 'Kolkata'],
    [/(দিল্লি|delhi)/i, 'New Delhi'],
    [/(লন্ডন|london)/i, 'London'],
    [/(নিউ\s*ইয়র্ক|নিউইয়র্ক|new\s*york)/i, 'New York'],
    [/(দুবাই|dubai)/i, 'Dubai'],
    [/(টোকিও|tokyo)/i, 'Tokyo'],
    [/(সিঙ্গাপুর|singapore)/i, 'Singapore'],
    [/(মালয়েশিয়া|মালয়েশিয়া|কুয়ালালামপুর|kuala lumpur)/i, 'Kuala Lumpur'],
    [/(রিয়াদ|রিয়াদ|riyadh)/i, 'Riyadh'],
  ];

  for (const [rx, city] of cityMap) {
    if (rx.test(query)) return { isWeather: true, cityHint: city };
  }

  // Try extracting English city word after "in" / "at" / "of"
  const enCity = query.match(/(?:weather|forecast|temperature)\s+(?:in|at|of|for)\s+([a-zA-Z\s]{2,24})/i);
  if (enCity) return { isWeather: true, cityHint: enCity[1].trim() };

  // Default to Dhaka for Bengali queries without a specified city
  return { isWeather: true, cityHint: hasBengali(query) ? 'Dhaka' : '' };
}

function detectNewsIntent(query: string): boolean {
  return /(নতুন\s*(?:কি|কী|খবর|তথ্য|আপডেট)|আজকের\s*খবর|সর্বশেষ|তাজা\s*খবর|নিউজ|ব্রেকিং|খবর|ঘটনা|সাম্প্রতিক|আপডেট|চলছে|দাম\s*কত|স্কোর|ম্যাচ|জিতেছে|জিতল|latest|news|breaking|update|recent|happening|trending|today|current|score|price|new\s+(?:info|information|feature|release|model))/i.test(
    query
  );
}

function needsWikipediaLookup(query: string): boolean {
  const q = query.trim();
  if (q.length < 4) return false;
  // Skip casual chat, memory checks, and creative/writing/coding tasks so AI starts streaming immediately
  if (
    /^(হ্যালো|হাই|সালাম|আসসালামু আলাইকুম|কেমন আছো|কেমন আছেন|ভালো আছি|মন খারাপ|ধন্যবাদ|হ্যাঁ|না|ঠিক আছে|ওকে|hello|hi|hey|thanks|ok|okay|yes|no|how are you)[!?.। ]*$/i.test(
      q
    )
  ) {
    return false;
  }
  if (
    /(গল্প|কবিতা|গান|রচনা|ইমেইল|চিঠি|আবেদন|ক্যাপশন|পোস্ট|শুভেচ্ছা|উইশ|কৌতুক|জোক|কোড\s*লেখো|স্ক্রিপ্ট|আইডিয়া|পরিকল্পনা|সাজেশন|মাথায়\s*রেখে|মাথায়\s*রেখে|আমার\s*(?:নাম|বাসা|শহর|পছন্দ|অফিস|বয়স|বয়স)|কী\s*কী\s*মনে|কি\s*কি\s*মনে|আরো\s*সহজ|আরও\s*সহজ|আরেকটু\s*সহজ|উদাহরণ\s*দাও|অনুবাদ|ট্রান্সলেট|write\s+a|poem|story|essay|email|letter|wish|greet|joke|code\s+for|script|plan|brainstorm|translate|simplify|more\s+example|remember\s+about\s+me)/i.test(
      q
    )
  ) {
    return false;
  }
  return /(কে|কী|কি|কখন|কোথায়|কোথায়|কেন|কীভাবে|কিভাবে|সম্পর্কে|ইতিহাস|বিজ্ঞান|ব্যাখ্যা|বলো|জানাও|দাও|কয়টি|কয়টি|কত|who|what|when|where|why|how|about|history|explain|tell|define)/i.test(
    q
  );
}

function cleanSearchTerms(query: string): string {
  return query
    .replace(
      /(সম্পর্কে|বিষয়ে|বিষয়ে|ব্যাপারে|বলো|বলুন|জানাও|দাও|আমাকে|একটু|কি|কী|কেন|কিভাবে|কীভাবে|কখন|কোথায়|কোথায়|কত|কয়টি|কয়টি|খবর|নতুন|আজকের|সর্বশেষ|তাজা|নিউজ|আপডেট|about|tell me|explain|what is|who is|latest|news|update|please|\?|।)/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchWeatherContext(city: string): Promise<{ text: string; citation?: CitationItem } | null> {
  if (!city) return null;
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!geoRes.ok) return null;
    const geo = (await geoRes.json()) as {
      results?: Array<{ name: string; country: string; latitude: number; longitude: number }>;
    };
    const place = geo.results?.[0];
    if (!place) return null;

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`,
      { signal: AbortSignal.timeout(4000) }
    );
    if (!wxRes.ok) return null;
    const wx = (await wxRes.json()) as {
      current?: {
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      daily?: {
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max: number[];
      };
    };
    if (!wx.current) return null;

    const desc = weatherCodeToBengali(wx.current.weather_code);
    const tomorrowMax = wx.daily?.temperature_2m_max?.[1];
    const tomorrowMin = wx.daily?.temperature_2m_min?.[1];
    const rainProb = wx.daily?.precipitation_probability_max?.[0];

    const text = `Live Weather for ${place.name}, ${place.country}:
- Condition: ${desc} (WMO code ${wx.current.weather_code})
- Temperature: ${wx.current.temperature_2m}°C (feels like ${wx.current.apparent_temperature}°C)
- Humidity: ${wx.current.relative_humidity_2m}%
- Wind speed: ${wx.current.wind_speed_10m} km/h
${rainProb !== undefined ? `- Today's rain probability: ${rainProb}%` : ''}
${tomorrowMax !== undefined ? `- Tomorrow forecast: ${tomorrowMin}°C to ${tomorrowMax}°C` : ''}`;

    return {
      text,
      citation: {
        title: `Live Weather: ${place.name} (Open-Meteo)`,
        url: 'https://open-meteo.com/',
      },
    };
  } catch {
    return null;
  }
}

async function fetchGoogleNewsRSS(
  query: string,
  isBn: boolean,
  isTopHeadlines: boolean
): Promise<{ text: string; citations: CitationItem[] } | null> {
  try {
    const cleaned = cleanSearchTerms(query);
    const useSearch = !isTopHeadlines && cleaned.length >= 2;
    const url = useSearch
      ? isBn
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(cleaned)}&hl=bn&gl=BD&ceid=BD:bn`
        : `https://news.google.com/rss/search?q=${encodeURIComponent(cleaned)}&hl=en-US&gl=US&ceid=US:en`
      : isBn
        ? 'https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn'
        : 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en';

    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const xml = await res.text();

    const items: Array<{ title: string; link: string; pubDate: string; source: string }> = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && items.length < 6) {
      const block = m[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const srcMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      if (titleMatch && linkMatch) {
        items.push({
          title: stripHtml(titleMatch[1]),
          link: decodeXmlEntities(linkMatch[1]).trim(),
          pubDate: dateMatch ? stripHtml(dateMatch[1]) : '',
          source: srcMatch ? stripHtml(srcMatch[1]) : 'Google News',
        });
      }
    }

    if (items.length === 0) return null;

    const text = `Live News Headlines (Google News):\n${items
      .map((it, i) => `${i + 1}. ${it.title} — ${it.source}${it.pubDate ? ` (${it.pubDate})` : ''}`)
      .join('\n')}`;
    const citations = items.slice(0, 4).map((it) => ({
      title: `${it.title.slice(0, 75)}${it.source ? ` · ${it.source}` : ''}`,
      url: it.link,
    }));

    return { text, citations };
  } catch {
    return null;
  }
}

async function fetchWikipediaSummary(
  query: string,
  lang: 'bn' | 'en'
): Promise<{ text: string; citation?: CitationItem } | null> {
  try {
    const cleaned = cleanSearchTerms(query);
    if (cleaned.length < 2) return null;
    const host = lang === 'bn' ? 'bn.wikipedia.org' : 'en.wikipedia.org';
    const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      cleaned
    )}&format=json&srlimit=2&utf8=1`;
    const sRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'BornoLocalAI/1.0 (https://localhost)' },
      signal: AbortSignal.timeout(4000),
    });
    if (!sRes.ok) return null;
    const sData = (await sRes.json()) as {
      query?: { search?: Array<{ title: string; snippet: string }> };
    };
    const top = sData.query?.search?.[0];
    if (!top) return null;

    const sumUrl = `https://${host}/api/rest_v1/page/summary/${encodeURIComponent(top.title)}`;
    const sumRes = await fetch(sumUrl, {
      headers: { 'User-Agent': 'BornoLocalAI/1.0 (https://localhost)' },
      signal: AbortSignal.timeout(4000),
    });
    if (!sumRes.ok) return null;
    const sum = (await sumRes.json()) as {
      title?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
    };
    if (!sum.extract) return null;

    const pageUrl =
      sum.content_urls?.desktop?.page ||
      `https://${host}/wiki/${encodeURIComponent(top.title)}`;

    return {
      text: `Wikipedia (${lang.toUpperCase()}) — ${sum.title}:\n${sum.extract.slice(0, 750)}`,
      citation: {
        title: `${sum.title} — Wikipedia (${lang.toUpperCase()})`,
        url: pageUrl,
      },
    };
  } catch {
    return null;
  }
}

async function fetchWikipediaFullExtract(
  query: string,
  lang: 'bn' | 'en',
  maxChars = 4200
): Promise<{ text: string; citation?: CitationItem } | null> {
  try {
    const cleaned = cleanSearchTerms(query);
    if (cleaned.length < 2) return null;
    const host = lang === 'bn' ? 'bn.wikipedia.org' : 'en.wikipedia.org';
    const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      cleaned
    )}&format=json&srlimit=1&utf8=1`;
    const sRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'BornoLocalAI/1.0 (https://localhost)' },
      signal: AbortSignal.timeout(4500),
    });
    if (!sRes.ok) return null;
    const sData = (await sRes.json()) as {
      query?: { search?: Array<{ title: string }> };
    };
    const top = sData.query?.search?.[0];
    if (!top) return null;

    const extUrl = `https://${host}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&titles=${encodeURIComponent(
      top.title
    )}&format=json&redirects=1&utf8=1`;
    const extRes = await fetch(extUrl, {
      headers: { 'User-Agent': 'BornoLocalAI/1.0 (https://localhost)' },
      signal: AbortSignal.timeout(5000),
    });
    if (!extRes.ok) return fetchWikipediaSummary(query, lang);
    const extData = (await extRes.json()) as {
      query?: { pages?: Record<string, { title?: string; extract?: string }> };
    };
    const pages = extData.query?.pages ? Object.values(extData.query.pages) : [];
    const page = pages[0];
    if (!page?.extract || page.extract.trim().length < 80) {
      return fetchWikipediaSummary(query, lang);
    }

    const title = page.title || top.title;
    const pageUrl = `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    return {
      text: `Wikipedia (${lang.toUpperCase()}) — ${title}:\n${page.extract.trim().slice(0, maxChars)}`,
      citation: {
        title: `${title} — Wikipedia (${lang.toUpperCase()})`,
        url: pageUrl,
      },
    };
  } catch {
    return fetchWikipediaSummary(query, lang);
  }
}

async function gatherLiveWebContext(
  query: string,
  isBn: boolean,
  forceWebSearch: boolean
): Promise<LiveContextResult> {
  const weatherIntent = detectWeatherIntent(query);
  const isNews = forceWebSearch || detectNewsIntent(query);
  const wantWiki = !weatherIntent.isWeather && (forceWebSearch || needsWikipediaLookup(query));

  const tasks: Array<Promise<{ kind: string; text: string; citations: CitationItem[] } | null>> = [];

  if (weatherIntent.isWeather && weatherIntent.cityHint) {
    tasks.push(
      fetchWeatherContext(weatherIntent.cityHint).then((r) =>
        r ? { kind: 'লাইভ আবহাওয়া', text: r.text, citations: r.citation ? [r.citation] : [] } : null
      )
    );
  }

  if (isNews) {
    const isGeneralHeadlines =
      /(আজকের\s*খবর|নতুন\s*(?:কি|কী)\s*খবর|তাজা\s*খবর|ব্রেকিং|top news|today'?s news|latest news|what'?s new)/i.test(
        query
      ) && cleanSearchTerms(query).length < 4;
    tasks.push(
      fetchGoogleNewsRSS(query, isBn, isGeneralHeadlines).then((r) =>
        r ? { kind: 'সর্বশেষ খবর', text: r.text, citations: r.citations } : null
      )
    );
  }

  if (wantWiki) {
    tasks.push(
      fetchWikipediaSummary(query, isBn ? 'bn' : 'en').then((r) =>
        r
          ? {
              kind: isBn ? 'উইকিপিডিয়া' : 'Wikipedia',
              text: r.text,
              citations: r.citation ? [r.citation] : [],
            }
          : null
      )
    );
  }

  if (tasks.length === 0) {
    return { contextText: '', citations: [], usedLiveWeb: false, sourcesSummary: [] };
  }

  const settled = await Promise.all(tasks);
  const valid = settled.filter((x): x is NonNullable<typeof x> => Boolean(x));

  const citationsMap = new Map<string, CitationItem>();
  for (const item of valid) {
    for (const c of item.citations) {
      if (c.url && !citationsMap.has(c.url)) citationsMap.set(c.url, c);
    }
  }

  return {
    contextText: valid.map((v) => v.text).join('\n\n'),
    citations: Array.from(citationsMap.values()).slice(0, 5),
    usedLiveWeb: valid.length > 0,
    sourcesSummary: valid.map((v) => v.kind),
  };
}

const META_MARKER = '---META_JSON---';

interface SmartAnswerResult {
  answer: string;
  knowledge: {
    title: string;
    summary: string;
    content: string;
    keywords: string[];
    sampleQuestions: string[];
    category: string;
    language: 'bn' | 'en';
  };
  rememberedFact?: string;
}

async function computeEmbedding(ai: GoogleGenAI, text: string): Promise<number[] | undefined> {
  try {
    const clean = text.trim().slice(0, 1200);
    if (!clean) return undefined;
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: clean,
    });
    const vals = res.embeddings?.[0]?.values;
    if (!Array.isArray(vals) || vals.length === 0) return undefined;
    // Normalize & round to 4 decimals so IndexedDB stays compact and fast
    let norm = 0;
    for (let i = 0; i < vals.length; i++) norm += vals[i] * vals[i];
    const inv = norm > 0 ? 1 / Math.sqrt(norm) : 1;
    return vals.map((v) => Math.round(v * inv * 10000) / 10000);
  } catch {
    return undefined;
  }
}

async function generateSmartHumanResponse(
  ai: GoogleGenAI,
  model: string,
  query: string,
  history: HistoryMessage[],
  localContext: LocalContextItem[],
  liveContext: LiveContextResult,
  isBn: boolean
): Promise<SmartAnswerResult> {
  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  const systemInstruction = isBn
    ? `তুমি BornoLocal AI — একজন অত্যন্ত বুদ্ধিমান, বন্ধুসুলভ ও মানুষের মতো সংবেদনশীল বাংলা ও ইংরেজি সহকারী।
তোমার কাজের ধরন:
১. **মানুষের মতো বোঝো**: ব্যবহারকারীর স্বাভাবিক কথা, কথ্য বাংলা, বাংলিশ, ভয়েস-টাইপিংয়ের ছোটখাটো বানান ভুল, আবেগ, ও আগের কথোপকথনের প্রসঙ্গ (যেমন "ওটা", "তার", "আরো বলো", "সহজ করে বোঝাও") নিখুঁতভাবে বুঝে উত্তর দাও।
২. **স্মার্ট ও গভীর উত্তর**: রোবটের মতো এক লাইনের শুষ্ক উত্তর না দিয়ে স্পষ্ট, তথ্যবহুল, সহজবোধ্য এবং প্রাসঙ্গিক উদাহরণসহ স্বাভাবিক বাংলায় উত্তর দাও।
৩. **নতুন ও লাইভ তথ্য**: নিচে যদি "Live Web Information" দেওয়া থাকে (যেমন সর্বশেষ খবর, লাইভ আবহাওয়া বা উইকিপিডিয়া), তবে তা নির্ভুলভাবে ব্যবহার করে নতুন তথ্য জানাও। না থাকলে বা নিশ্চিত না হলে বানিয়ে ভুল তথ্য বলবে না।
৪. **ব্যবহারকারীর মেমোরি মনে রাখো**: নিচে যদি "User's Local Memory" থাকে, তা স্বাভাবিকভাবে মাথায় রেখে উত্তর দাও।
৫. **কথা শোনার উপযোগী**: অপ্রয়োজনীয় রোবটিক ভূমিকা এড়িয়ে সুন্দর ও প্রাঞ্জলভাবে লেখো।
৬. **মেটাডেটা**: তোমার মূল উত্তরের একেবারে শেষে নতুন লাইনে "${META_MARKER}" লিখে ঠিক একটি JSON অবজেক্ট দাও (এটি ইউজারকে দেখানো হবে না, শুধু ডিভাইসে শেখার ও একই প্রশ্ন অন্যভাবে করলেও চেনার জন্য ব্যবহার হবে):
{"saveToMemory":true,"title":"সংক্ষিপ্ত শিরোনাম","summary":"এক লাইনের সারসংক্ষেপ","keywords":["শব্দ১","word1"],"sampleQuestions":["একই প্রশ্ন ভিন্নভাবে ১","কথ্য বাংলায় প্রশ্ন","banglish question","english version"],"category":"General","rememberedFact":null}
"sampleQuestions"-এ অবশ্যই ৪-৫টি ভিন্ন উপায়ে (ফর্মাল বাংলা, কথ্য বাংলা, প্রতিশব্দ দিয়ে, বাংলিশ ও ইংরেজিতে) একই প্রশ্নটি লিখবে যাতে ভবিষ্যতে ইউজার যেভাবেই জিজ্ঞেস করুক চেনা যায়।
যদি ব্যবহারকারী নিজে নিজের সম্পর্কে কোনো ব্যক্তিগত তথ্য বলে (যেমন "আমার নাম...", "আমি থাকি...", "আমার পছন্দ...", "আমার অফিস..."), তবে "rememberedFact"-এ সেই তথ্যটি স্পষ্ট বাংলা বাক্যে লেখো; নাহলে null রাখো।`
    : `You are BornoLocal AI — an intelligent, warm, deeply perceptive assistant that understands natural human conversation, informal phrasing, speech-to-text typos, emotional tone, and follow-up context.
Guidelines:
1. Give smart, clear, well-reasoned, natural answers with helpful examples — avoid dry robotic one-liners.
2. When "Live Web Information" is provided below (live news, live weather, Wikipedia), synthesize it accurately to give genuinely fresh, current information. Never fabricate facts you don't know.
3. Naturally use "User's Local Memory" when relevant to remember what the user taught you.
4. Write cleanly for both reading and voice playback.
5. After your natural response, on a new line write "${META_MARKER}" followed by a single JSON object (hidden from user, used to save offline knowledge and recognize paraphrased questions):
{"saveToMemory":true,"title":"Short title","summary":"One-sentence summary","keywords":["keyword1","keyword2"],"sampleQuestions":["paraphrased question 1","casual phrasing","synonym phrasing","bengali phrasing"],"category":"General","rememberedFact":null}
Always include 4-5 diverse ways a user might ask the same question in "sampleQuestions".
If the user mentions a personal fact about themselves (name, location, preference, schedule), put it in "rememberedFact"; otherwise null.`;

  const historyBlock =
    history.length > 0
      ? `Recent conversation:\n${history
          .slice(-10)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 500)}`)
          .join('\n')}\n\n`
      : '';

  const localBlock =
    localContext.length > 0
      ? `User's Local Memory (saved on device):\n${localContext
          .slice(0, 5)
          .map((item, i) => `${i + 1}. [${item.source}] ${item.title}: ${item.content.slice(0, 350)}`)
          .join('\n')}\n\n`
      : '';

  const liveBlock = liveContext.contextText
    ? `Live Web Information (fetched right now):\n${liveContext.contextText}\n\n`
    : '';

  const prompt = `Current local time (Dhaka, Bangladesh): ${nowStr}\n\n${localBlock}${liveBlock}${historyBlock}User message: ${query}`;

  const interaction = await ai.interactions.create({
    model,
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: model === 'gemini-4-hydrogen' ? 'medium' : 'low',
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim() || '';
  if (!rawText) throw new Error('Empty response from model');

  let answer = rawText;
  let meta: {
    saveToMemory?: boolean;
    title?: string;
    summary?: string;
    keywords?: string[];
    sampleQuestions?: string[];
    category?: string;
    rememberedFact?: string | null;
  } = {};

  const markerIdx = rawText.indexOf(META_MARKER);
  if (markerIdx !== -1) {
    answer = rawText.slice(0, markerIdx).trim();
    const jsonPart = rawText
      .slice(markerIdx + META_MARKER.length)
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    try {
      meta = JSON.parse(jsonPart);
    } catch {
      meta = {};
    }
  }

  const sampleQuestions = Array.from(
    new Set([
      query.trim(),
      ...(Array.isArray(meta.sampleQuestions)
        ? meta.sampleQuestions.map(String).map((s) => s.trim()).filter(Boolean)
        : []),
    ])
  ).slice(0, 8);

  return {
    answer: answer || rawText,
    knowledge: {
      title: String(meta.title || query.slice(0, 72)),
      summary: String(meta.summary || answer.slice(0, 180)),
      content: answer,
      keywords: Array.isArray(meta.keywords) ? meta.keywords.map(String).slice(0, 14) : [],
      sampleQuestions,
      category: String(meta.category || (liveContext.usedLiveWeb ? 'Live Web' : 'Conversation')),
      language: isBn ? 'bn' : 'en',
    },
    rememberedFact:
      typeof meta.rememberedFact === 'string' && meta.rememberedFact.trim().length >= 4
        ? meta.rememberedFact.trim()
        : undefined,
  };
}

function buildAiPromptContext(
  query: string,
  history: HistoryMessage[],
  userMemories: LocalContextItem[],
  localContext: LocalContextItem[],
  liveContext: LiveContextResult
): string {
  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'full',
    timeStyle: 'short',
  });

  const userMemBlock =
    userMemories.length > 0
      ? `About this user (personal facts saved in local memory — use naturally when relevant, never invent facts):\n${userMemories
          .slice(0, 10)
          .map((item, i) => `${i + 1}. ${item.content.slice(0, 300)}`)
          .join('\n')}\n\n`
      : '';

  const localBlock =
    localContext.length > 0
      ? `Complete Relevant Knowledge Chapters saved on device (read ALL of them carefully, analyze indirect/twisted/colloquial wording, connect facts across chapters, and synthesize a complete, strictly accurate answer — do NOT copy-paste verbatim):\n${localContext
          .slice(0, 8)
          .map((item, i) => `${i + 1}. [${item.source}] ${item.title}:\n${item.content.slice(0, 1400)}`)
          .join('\n\n')}\n\n`
      : '';

  const liveBlock = liveContext.contextText
    ? `Live Web Information (fetched just now):\n${liveContext.contextText}\n\n`
    : '';

  const historyBlock =
    history.length > 0
      ? `Conversation so far:\n${history
          .slice(-12)
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 900)}`)
          .join('\n')}\n\n`
      : '';

  return `Current local time (Dhaka, Bangladesh): ${nowStr}\n\n${userMemBlock}${localBlock}${liveBlock}${historyBlock}User: ${query}`;
}

function buildStreamingSystemInstruction(isBn: boolean): string {
  return isBn
    ? `তুমি BornoLocal AI — একজন আধুনিক, গভীর বুদ্ধিমান, সৃজনশীল এবং অত্যন্ত নির্ভুল ব্যক্তিগত AI সহকারী (ঠিক যেন একজন অভিজ্ঞ বিশেষজ্ঞ ও বিশ্লেষকের মতো চিন্তা করে ও কথা বলে)।

তোমার মূল বৈশিষ্ট্য:
১. **ঘুরিয়ে-পেঁচিয়ে করা প্রশ্ন গভীরভাবে বিশ্লেষণ করো**: ব্যবহারকারী যদি পরোক্ষভাবে, রূপক দিয়ে, কথ্য বাংলা/বাংলিশে, লক্ষণ বর্ণনা করে (যেমন "বোর্ড বারবার রিস্টার্ট হচ্ছে কেন?"), অথবা সরাসরি নাম না নিয়ে প্রশ্ন করে, তবে প্রথমে কথোপকথনের প্রসঙ্গ ও নিচের জ্ঞান অধ্যায়গুলো মিলিয়ে আসল উদ্দেশ্যটি বুঝে নাও, তারপর একাধিক অধ্যায়ের তথ্য সংযুক্ত করে সম্পূর্ণ, নির্ভুল ও স্পষ্ট উত্তর দাও।
২. **সম্পূর্ণ ও সঠিক তথ্য (ভুল তথ্য নয়)**: সংরক্ষিত অধ্যায় ও "Live Web Information" থেকে সঠিক সংখ্যা, নাম, শর্ত, সীমাবদ্ধতা ও কারণ যাচাই করে উত্তর দাও। কোনো তথ্য নিশ্চিত না হলে অনুমান করে ভুল কিছু বলবে না—বরং যেটুকু নিশ্চিত তা স্পষ্ট করে বলবে এবং বাকিটা জানাবে।
৩. **সৃজনশীল ও কার্যকর সহায়তা**: গল্প, কবিতা, ইমেইল, পরিকল্পনা, কোড, বিশ্লেষণ, অনুবাদ, বা সহজ ব্যাখ্যা—যা-ই চাওয়া হোক, উচ্চমানের ও সরাসরি ব্যবহারযোগ্য উত্তর দাও।
৪. **মেমোরি স্বাভাবিকভাবে ব্যবহার করো**: নিচে "About this user" বা "Complete Relevant Knowledge Chapters" থাকলে তা মানুষের মতো স্বাভাবিক কথায় কাজে লাগাও—রোবটের মতো "আমার লোকাল মেমোরি অনুযায়ী..." বলার দরকার নেই (শুধু সরাসরি জানতে চাইলে বলবে)।
৫. **সততা**: কোনো পুরো বিষয় অফলাইনে সেভ না থাকলে মিথ্যা করে "আমি সব শিখে রেখে দিয়েছি" বলবে না—প্রাসঙ্গিক আসল তথ্যই দেবে।
৬. **সুন্দর ও গোছানো ফরম্যাট**: প্রয়োজনে সংক্ষিপ্ত শিরোনাম (###), বুলেট পয়েন্ট, নম্বরযুক্ত তালিকা, বোল্ড গুরুত্ব, ও কোড ব্লক ব্যবহার করো—কিন্তু সাধারণ কথাবার্তায় স্বাভাবিক, সংক্ষিপ্ত ও উষ্ণ গদ্যে উত্তর দাও। অপ্রয়োজনীয় ভূমিকা বা শেষে "---META_JSON---" কখনো লিখবে না।`
    : `You are BornoLocal AI — a deeply analytical, accurate, creative, and warm personal AI assistant.

Core principles:
1. Analyze twisted, indirect, colloquial, symptom-based, or pronoun-heavy questions carefully: infer what the user really means from conversation history and the saved knowledge chapters, combine facts across multiple chapters, and give a complete, accurate answer.
2. Prioritize factual accuracy above all: verify numbers, constraints, exceptions, and cause-and-effect against saved chapters and Live Web Information. Never guess or fabricate facts.
3. Excel at reasoning, coding, writing, explaining simply or deeply, translating, planning, and brainstorming.
4. Use "About this user" and "Complete Relevant Knowledge Chapters" naturally without robotically announcing "According to my local memory...".
5. Never falsely promise that you memorized an entire encyclopedia unless it is actually stored as a topic pack.
6. Format cleanly with Markdown (headings, bullet lists, numbered steps, fenced code blocks) when helpful; stay concise and conversational for casual chats. Never append metadata JSON.`;
}

function sendSse(res: express.Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'bornolocal-smart-hybrid-engine' });
  });

  app.post('/api/embed', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length > 2000) {
        res.status(400).json({ error: 'Invalid text for embedding.' });
        return;
      }
      const ai = getAiClient();
      const embedding = await computeEmbedding(ai, text);
      if (!embedding) {
        res.status(502).json({ error: 'Failed to generate embedding.' });
        return;
      }
      res.json({ embedding });
    } catch (err) {
      res.status(isQuotaError(err) ? 429 : 500).json({
        error: err instanceof Error ? err.message : 'Embedding request failed.',
      });
    }
  });

  // Real-time token-by-token streaming AI chat endpoint (SSE)
  app.post('/api/chat/stream', async (req, res) => {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!rawQuery || rawQuery.length > 3000) {
      res.status(400).json({ error: 'Please provide a valid message (1-3000 characters).' });
      return;
    }

    const history: HistoryMessage[] = Array.isArray(req.body?.history)
      ? req.body.history
          .filter(
            (m: unknown): m is HistoryMessage =>
              Boolean(m) &&
              typeof m === 'object' &&
              ((m as HistoryMessage).role === 'user' || (m as HistoryMessage).role === 'assistant') &&
              typeof (m as HistoryMessage).text === 'string'
          )
          .slice(-12)
      : [];

    const userMemories: LocalContextItem[] = Array.isArray(req.body?.userMemories)
      ? req.body.userMemories
          .filter(
            (x: unknown): x is LocalContextItem =>
              Boolean(x) && typeof x === 'object' && typeof (x as LocalContextItem).content === 'string'
          )
          .slice(0, 10)
      : [];

    const localContext: LocalContextItem[] = Array.isArray(req.body?.localContext)
      ? req.body.localContext
          .filter(
            (x: unknown): x is LocalContextItem =>
              Boolean(x) && typeof x === 'object' && typeof (x as LocalContextItem).content === 'string'
          )
          .slice(0, 8)
      : [];

    const forceWebSearch = req.body?.useWebSearch === true;
    const isBn = hasBengali(rawQuery);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const ai = getAiClient();

      // Decide fast whether to show a live-web status hint
      const willCheckLive =
        forceWebSearch ||
        detectWeatherIntent(rawQuery).isWeather ||
        detectNewsIntent(rawQuery) ||
        needsWikipediaLookup(rawQuery);

      sendSse(res, 'status', {
        message: willCheckLive
          ? isBn
            ? 'সর্বশেষ তথ্য যাচাই করছে...'
            : 'Checking live info...'
          : isBn
            ? 'চিন্তা করছে...'
            : 'Thinking...',
      });

      const liveContext = await gatherLiveWebContext(rawQuery, isBn, forceWebSearch);
      if (clientClosed) {
        res.end();
        return;
      }

      if (liveContext.usedLiveWeb) {
        sendSse(res, 'sources', {
          citations: liveContext.citations,
          webSources: liveContext.sourcesSummary,
        });
        sendSse(res, 'status', {
          message: isBn ? 'উত্তর তৈরি করছে...' : 'Writing response...',
        });
      }

      const prompt = buildAiPromptContext(
        rawQuery,
        history,
        userMemories,
        localContext,
        liveContext
      );
      const systemInstruction = buildStreamingSystemInstruction(isBn);

      // Adaptive reasoning depth: use 'low' for analytical/coding/explanation tasks, 'minimal' for instant chat
      const needsDeepReasoning =
        /(কোড|ক্যালকুলেটর|প্রোগ্রাম|পার্থক্য|তুলনা|ব্যাখ্যা|কেন|কিভাবে|কীভাবে|সমস্যা|সমাধান|বিশ্লেষণ|পরিকল্পনা|গল্প|রচনা|ইমেইল|আবেদন|code|program|compare|difference|explain|why|how|solve|analyze|plan|write|essay|email|debug)/i.test(
          rawQuery
        );

      const streamModel = async (modelName: string) => {
        const thinkingLevel =
          modelName === 'gemini-3.5-flash-lite'
            ? needsDeepReasoning
              ? 'low'
              : 'minimal'
            : 'low';
        const stream = await ai.interactions.create({
          model: modelName,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinkingLevel },
          stream: true,
          store: false,
        });

        let fullText = '';
        for await (const event of stream) {
          if (clientClosed) break;
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            emittedAny = true;
            fullText += event.delta.text;
            sendSse(res, 'delta', { text: event.delta.text });
          }
        }
        return fullText;
      };

      // Use gemini-3.5-flash-lite first for sub-second streaming (gemini-4-hydrogen free tier caps at 20/day with 30s+ 429 waits)
      let usedModel = 'gemini-3.5-flash-lite';
      let fullAnswer = '';
      let emittedAny = false;

      try {
        fullAnswer = await streamModel(usedModel);
      } catch (primaryErr) {
        if (!emittedAny && !clientClosed && isFallbackableError(primaryErr)) {
          usedModel = 'gemini-helium';
          fullAnswer = await streamModel(usedModel);
        } else {
          throw primaryErr;
        }
      }

      if (!clientClosed) {
        sendSse(res, 'done', {
          answer: fullAnswer.trim(),
          citations: liveContext.citations,
          webSources: liveContext.sourcesSummary,
          usedWebSearch: liveContext.usedLiveWeb,
          model: usedModel,
        });
      }
    } catch (err) {
      if (!clientClosed) {
        const message = isQuotaError(err)
          ? 'অনলাইন API কোটা সাময়িকভাবে শেষ হয়ে গেছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
          : err instanceof Error
            ? err.message
            : 'Streaming response failed.';
        console.error('[/api/chat/stream] Error:', err);
        sendSse(res, 'error', { error: message });
      }
    } finally {
      res.end();
    }
  });

  // Silent background memory distiller: saves ONLY clean reusable knowledge & updates evolving user facts
  app.post('/api/memory/extract', async (req, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim() : '';
      const usedWebSearch = req.body?.usedWebSearch === true;
      if (!query || !answer || query.length > 2000 || answer.length > 6000) {
        res.status(400).json({ error: 'Invalid memory extraction payload.' });
        return;
      }

      // Skip obvious tiny greetings/acknowledgements immediately without spending an API call
      if (
        /^(হ্যালো|হাই|সালাম|আসসালামু আলাইকুম|কেমন আছো|কেমন আছেন|ভালো আছি|ধন্যবাদ|ওকে|ঠিক আছে|হ্যাঁ|না|hello|hi|hey|thanks|thank you|ok|okay|yes|no|bye)[!?.। ]*$/i.test(
          query
        )
      ) {
        res.json({ shouldSaveKnowledge: false, userMemory: { shouldSave: false } });
        return;
      }

      const isBn = hasBengali(query) || hasBengali(answer);
      const ai = getAiClient();

      const prompt = `Analyze this conversation turn and decide what should be stored permanently in the user's offline device memory.

Rules:
1. "userMemory": Set shouldSave=true ONLY if the user explicitly or implicitly states a lasting personal fact about themselves (name, nickname, city/home, job, workplace, schedule, likes/dislikes, family, goals, preferred style). Write "fact" as a concise, clear statement (in ${isBn ? 'Bengali' : 'English'}). Set "topicKey" to a short snake_case key representing that attribute (e.g. "user_name", "user_city", "user_job", "user_office_hours", "user_favorite_drink", "user_language_pref") so future updates replace the old value! If no personal fact was shared, set shouldSave=false.
2. "shouldSaveKnowledge": Set true ONLY if the turn contains genuinely reusable factual knowledge, concept explanations, how-to guides, or reference facts worth recalling offline later. Set FALSE for greetings, jokes, ephemeral weather/breaking-news updates, one-off creative stories/emails/poems, or follow-ups like "say it simpler" / "give an example" (unless it is a complete self-contained fact).
3. For "sampleQuestions", write 4-5 diverse ways a user might ask the same question later (formal BN, casual BN, synonyms, Banglish, English).

User said: ${query.slice(0, 800)}
Assistant replied: ${answer.slice(0, 1800)}
Used live web data: ${usedWebSearch}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              shouldSaveKnowledge: { type: 'boolean' },
              title: { type: 'string' },
              summary: { type: 'string' },
              keywords: { type: 'array', items: { type: 'string' } },
              sampleQuestions: { type: 'array', items: { type: 'string' } },
              category: { type: 'string' },
              userMemory: {
                type: 'object',
                properties: {
                  shouldSave: { type: 'boolean' },
                  fact: { type: 'string' },
                  topicKey: { type: 'string' },
                },
                required: ['shouldSave'],
              },
            },
            required: ['shouldSaveKnowledge', 'userMemory'],
          },
        },
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        shouldSaveKnowledge?: boolean;
        title?: string;
        summary?: string;
        keywords?: string[];
        sampleQuestions?: string[];
        category?: string;
        userMemory?: { shouldSave?: boolean; fact?: string; topicKey?: string };
      };

      const wantKnowledge = Boolean(parsed.shouldSaveKnowledge && parsed.title);
      const wantUserMem = Boolean(
        parsed.userMemory?.shouldSave &&
          parsed.userMemory?.fact &&
          parsed.userMemory.fact.trim().length >= 4
      );

      const sampleQuestions = Array.from(
        new Set([
          query,
          ...(Array.isArray(parsed.sampleQuestions)
            ? parsed.sampleQuestions.map(String).map((s) => s.trim()).filter(Boolean)
            : []),
        ])
      ).slice(0, 8);

      const [knowledgeEmbedding, userMemoryEmbedding] = await Promise.all([
        wantKnowledge
          ? computeEmbedding(
              ai,
              `${parsed.title}\n${sampleQuestions.join('\n')}\n${parsed.summary || answer.slice(0, 200)}`
            )
          : Promise.resolve(undefined),
        wantUserMem
          ? computeEmbedding(ai, parsed.userMemory!.fact!.trim())
          : Promise.resolve(undefined),
      ]);

      res.json({
        shouldSaveKnowledge: wantKnowledge,
        knowledge: wantKnowledge
          ? {
              title: String(parsed.title).slice(0, 90),
              summary: String(parsed.summary || answer.slice(0, 180)).slice(0, 240),
              content: answer.slice(0, 2500),
              keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String).slice(0, 14) : [],
              sampleQuestions,
              embedding: knowledgeEmbedding,
              category: String(parsed.category || (usedWebSearch ? 'Live Web' : 'Learned Fact')),
              language: isBn ? 'bn' : 'en',
            }
          : undefined,
        userMemory: wantUserMem
          ? {
              shouldSave: true,
              fact: parsed.userMemory!.fact!.trim(),
              topicKey: parsed.userMemory!.topicKey?.trim() || undefined,
              embedding: userMemoryEmbedding,
            }
          : { shouldSave: false },
      });
    } catch (err) {
      console.error('[/api/memory/extract] Error:', err);
      res.json({ shouldSaveKnowledge: false, userMemory: { shouldSave: false } });
    }
  });

  // Deep Topic Learning Pack: learns a COMPLETE subject as rich, structured reference chapters
  // (NOT canned Q&A pairs!), grounded in Wikipedia + comprehensive technical knowledge, so the AI
  // can synthesize an answer to ANY question asked about the subject — online or offline!
  app.post('/api/learn-topic', async (req, res) => {
    try {
      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
      const originalQuery =
        typeof req.body?.query === 'string' ? req.body.query.trim() : topic;
      if (!topic || topic.length < 2 || topic.length > 160) {
        res.status(400).json({ error: 'Please provide a valid topic to learn (2-160 chars).' });
        return;
      }

      const isBn = hasBengali(originalQuery) || hasBengali(topic);
      const ai = getAiClient();

      // Gather full Wikipedia extracts in parallel for deep factual grounding (both EN and BN when useful)
      const [wikiEn, wikiBn] = await Promise.all([
        fetchWikipediaFullExtract(topic, 'en', 4200),
        isBn ? fetchWikipediaFullExtract(topic, 'bn', 3000) : Promise.resolve(null),
      ]);

      const wikiContext = [wikiEn?.text, wikiBn?.text].filter(Boolean).join('\n\n');
      const citations: CitationItem[] = [wikiEn?.citation, wikiBn?.citation].filter(
        (c): c is CitationItem => Boolean(c)
      );

      const prompt = `Build a COMPLETE, encyclopedic offline knowledge book about "${topic}" in ${
        isBn
          ? 'clear, natural Bengali (keeping technical terms, pin labels, protocols, units, and code accurate in English)'
          : 'clear, natural English'
      }.

IMPORTANT: Do NOT write Q&A pairs or FAQ lists. Write PURE, dense, self-contained factual chapters — like a well-organized textbook/reference manual — so an AI reading these chapters can analyze and generate accurate answers to ANY direct OR twisted/indirect question about "${topic}".

${wikiContext ? `Verified reference from Wikipedia:\n${wikiContext}\n\n` : ''}Generate:
1. "topicName": Clean canonical topic name (e.g. "ESP32").
2. "overviewReply": A concise, warm ${
        isBn ? 'Bengali' : 'English'
      } message explaining that you learned the complete subject (without Q&A memorization) as organized knowledge chapters stored on the device, ready to analyze and answer any direct or indirect question from it.
3. "chapters": 8 to 10 rich, thorough, non-overlapping factual chapters covering the ENTIRE subject deeply (each chapter should have 8 to 12 detailed bullet facts separated by "\\n", covering exact numbers, edge cases, cause-and-effect, and practical symptoms):
   - Chapter 1: Core introduction, history, purpose, and why it is important
   - Chapter 2: Complete architecture, variants/models/versions & comparisons (exact names, differences, and which model to choose for camera/AI/low-cost/etc.)
   - Chapter 3: Full technical specifications with exact numbers and units (CPU, clock, memory, flash, voltage, current, dimensions, speed, limits, etc.)
   - Chapter 4: Complete anatomy / structure / pinout / components (for hardware: exact board pin counts like 30/38-pin, every GPIO group, input-only pins like GPIO 34-39, ADC1/ADC2, DAC, PWM, Touch, strapping pins, power/EN/GND/boot pins; for non-hardware: core parts/layers/modules)
   - Chapter 5: Communication, interfaces, protocols, or key capabilities (e.g. Wi-Fi standards, Bluetooth Classic/BLE, I2C, SPI, UART, CAN, I2S, PWM, sleep modes & battery savings)
   - Chapter 6: How it works internally (mechanisms, workflow, lifecycle, cause-and-effect explained clearly)
   - Chapter 7: Setup, tools, programming languages/frameworks (e.g. C/C++ Arduino IDE, ESP-IDF, MicroPython, CircuitPython) AND a concise, real working fenced code block (e.g. \`\`\`cpp ... \`\`\` LED blink or starter example)
   - Chapter 8: Real-world applications, project ideas, and best practices (home automation, lighting, sensors, cameras, cloud, robotics, etc.)
   - Chapter 9: Common mistakes, limitations, conflicts, symptoms, troubleshooting, and safety warnings (e.g. 3.3V logic vs 5V permanent damage, ADC2 vs Wi-Fi conflict when measuring analog signals, boot-loop strapping pins, brownout/restart from insufficient USB current)
   Each chapter MUST have:
   - "title": Descriptive chapter title containing "${topic}"
   - "summary": 1 concise sentence summarizing what this chapter covers
   - "content": Rich, factual Markdown where EVERY bullet fact starts on its own NEW line ("\\n- ") with concrete numbers, names, causes, and effects. Always separate bullets with "\\n".
   - "keywords": 14-20 search concepts/terms covering technical labels, Bengali colloquial terms, Banglish, English, AND indirect symptoms/use-cases (e.g. "রিস্টার্ট", "পুড়ে যাওয়া", "পাঁচ ভোল্ট", "ক্যামেরা", "ব্যাটারি সাশ্রয়", "অ্যানালগ মাপা")

Be strictly accurate — never fabricate fake specifications.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              topicName: { type: 'string' },
              overviewReply: { type: 'string' },
              chapters: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    summary: { type: 'string' },
                    content: { type: 'string' },
                    keywords: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['title', 'summary', 'content', 'keywords'],
                },
              },
            },
            required: ['topicName', 'overviewReply', 'chapters'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        topicName?: string;
        overviewReply?: string;
        chapters?: Array<{
          title: string;
          summary: string;
          content: string;
          keywords: string[];
        }>;
      };

      const topicName = String(parsed.topicName || topic).trim();
      const rawChapters = Array.isArray(parsed.chapters) ? parsed.chapters.slice(0, 10) : [];

      if (rawChapters.length === 0) {
        throw new Error('Could not generate subject knowledge chapters.');
      }

      // Normalize glued bullets (e.g. "।- " or ".- ") onto clean separate lines while keeping fenced code blocks intact
      const normalizeChapterMarkdown = (raw: string): string => {
        const parts = String(raw || '').split(/(```[\s\S]*?```)/g);
        return parts
          .map((part) => {
            if (part.startsWith('```')) return `\n${part.trim()}\n`;
            return part
              .replace(/([।.!?):])\s*-\s+(?=\S)/g, '$1\n- ')
              .replace(/^\s*-\s+/gm, '- ')
              .trim();
          })
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      };

      const cleanedChapters = rawChapters.map((ch) => ({
        ...ch,
        content: normalizeChapterMarkdown(ch.content),
      }));

      // Compute semantic embedding per chapter (pure subject knowledge — NO Q&A cards!)
      const embeddings = await Promise.all(
        cleanedChapters.map((ch) =>
          computeEmbedding(
            ai,
            `${topicName} — ${ch.title}\n${ch.summary}\n${String(ch.content).slice(0, 900)}`
          )
        )
      );

      const topicSlug = topicName
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);

      const entries = cleanedChapters.map((ch, idx) => ({
        title: String(ch.title),
        summary: String(ch.summary || ch.content.slice(0, 160)),
        content: String(ch.content),
        keywords: Array.from(
          new Set([topicName, ...(Array.isArray(ch.keywords) ? ch.keywords.map(String) : [])])
        ).slice(0, 18),
        sampleQuestions: [],
        category: topicName,
        topicKey: `topic:${topicSlug || 'general'}`,
        embedding: embeddings[idx],
        language: isBn ? ('bn' as const) : ('en' as const),
      }));

      res.json({
        topicName,
        topicKey: `topic:${topicSlug || 'general'}`,
        overviewReply:
          parsed.overviewReply ||
          (isBn
            ? `${topicName} সম্পর্কে প্রশ্নোত্তর মুখস্থ না করে পুরো বিষয়টি ${rawChapters.length}টি বিস্তারিত জ্ঞান অধ্যায়ে সাজিয়ে আপনার ডিভাইসে সেভ করে নিয়েছি। এখন এই বিষয়ে যেকোনো প্রশ্ন করুন — আমি সেই অধ্যায়গুলো থেকে উত্তর তৈরি করে দেব!`
            : `I learned ${topicName} as ${rawChapters.length} complete, structured knowledge chapters (not pre-written Q&A lists) stored on your device. Ask me anything about it and I will generate the answer from these chapters!`),
        modulesCount: rawChapters.length,
        factsCount: 0,
        entries,
        citations,
      });
    } catch (err) {
      const message = isQuotaError(err)
        ? 'অনলাইন API কোটা সাময়িকভাবে শেষ হয়ে গেছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
        : err instanceof Error
          ? err.message
          : 'Topic learning failed.';
      console.error('[/api/learn-topic] Error:', err);
      res.status(isQuotaError(err) ? 429 : 500).json({ error: message });
    }
  });

  app.post('/api/learn', async (req, res) => {
    try {
      const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!rawQuery || rawQuery.length > 1500) {
        res.status(400).json({ error: 'Please provide a valid message (1-1500 characters).' });
        return;
      }

      const history: HistoryMessage[] = Array.isArray(req.body?.history)
        ? req.body.history
            .filter(
              (m: unknown): m is HistoryMessage =>
                Boolean(m) &&
                typeof m === 'object' &&
                ((m as HistoryMessage).role === 'user' ||
                  (m as HistoryMessage).role === 'assistant') &&
                typeof (m as HistoryMessage).text === 'string'
            )
            .slice(-10)
        : [];

      const localContext: LocalContextItem[] = Array.isArray(req.body?.localContext)
        ? req.body.localContext
            .filter(
              (x: unknown): x is LocalContextItem =>
                Boolean(x) &&
                typeof x === 'object' &&
                typeof (x as LocalContextItem).content === 'string'
            )
            .slice(0, 5)
        : [];

      const forceWebSearch = req.body?.useWebSearch === true;
      const isBn = hasBengali(rawQuery);
      const ai = getAiClient();

      // Fetch real live web context (Google News RSS, Live Weather, Wikipedia) in parallel!
      const liveContext = await gatherLiveWebContext(rawQuery, isBn, forceWebSearch);

      let result: SmartAnswerResult;
      try {
        result = await generateSmartHumanResponse(
          ai,
          'gemini-3.5-flash-lite',
          rawQuery,
          history,
          localContext,
          liveContext,
          isBn
        );
      } catch (primaryErr) {
        if (isFallbackableError(primaryErr)) {
          result = await generateSmartHumanResponse(
            ai,
            'gemini-helium',
            rawQuery,
            history,
            localContext,
            liveContext,
            isBn
          );
        } else {
          throw primaryErr;
        }
      }

      // Compute semantic embedding for the saved knowledge entry (and optional remembered fact)
      const [knowledgeEmbedding, rememberedEmbedding] = await Promise.all([
        computeEmbedding(
          ai,
          `${result.knowledge.title}\n${result.knowledge.sampleQuestions.join('\n')}\n${result.knowledge.summary}`
        ),
        result.rememberedFact ? computeEmbedding(ai, result.rememberedFact) : Promise.resolve(undefined),
      ]);

      res.json({
        answer: result.answer,
        usedWebSearch: liveContext.usedLiveWeb,
        webSources: liveContext.sourcesSummary,
        rememberedFact: result.rememberedFact,
        rememberedEmbedding,
        knowledge: {
          ...result.knowledge,
          embedding: knowledgeEmbedding,
        },
        citations: liveContext.citations,
      });
    } catch (err) {
      const message = isQuotaError(err)
        ? 'অনলাইন API কোটা সাময়িকভাবে শেষ হয়ে গেছে। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা অফলাইনে “মনে রাখো ...” বলে শেখান।'
        : err instanceof Error
          ? err.message
          : 'Online learning request failed.';
      console.error('[/api/learn] Error:', err);
      res.status(isQuotaError(err) ? 429 : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // HMR is disabled behind the reverse proxy; provide a WebSocket-free /@vite/client
    // implementing the exact exports Vite CSS/JS dev modules import so no failed WS errors fire.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let el = sheets.get(id);
  if (!el) {
    el = document.createElement('style');
    el.setAttribute('type', 'text/css');
    el.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(el);
    sheets.set(id, el);
  }
  el.textContent = content;
}
export function removeStyle(id) {
  const el = sheets.get(id);
  if (el) {
    el.remove();
    sheets.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BornoLocal AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
