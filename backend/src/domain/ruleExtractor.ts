import { romanizeReport } from './devanagari.js';
import type { ExtractedReport, NeedType } from './types.js';

/**
 * Deterministic, offline extractor for English / Hinglish reports.
 *
 * Role (DECISIONS.md D-006): Phase 1 extractor, and permanent FALLBACK when Amazon Bedrock is
 * unavailable or returns invalid JSON. It is NOT a mock: it is a real, tested heuristic,
 * but it is less accurate than the LLM, so every request records `extraction_method`.
 */

const NUMBER_WORDS: Record<string, number> = {
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  a: 1, an: 1, single: 1, couple: 2, // "a couple" → 2 handled by order below
  // Hindi / Hinglish (romanised)
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, chhah: 6,
  saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10,
};

/** Words that, when following a number, mean the number counts people. */
const PEOPLE_NOUNS = [
  'log', 'logo', 'logon', 'people', 'persons', 'person', 'men', 'man', 'women', 'woman', 'kids', 'children',
  'child', 'bachche', 'bacche', 'bachhe', 'baccha', 'bachcha', 'aadmi', 'admi', 'aurat', 'aurtein', 'buzurg',
  'elderly', 'old', 'homeless', 'family', 'families', 'parivar', 'jan', 'janey', 'bande', 'banda',
];

const NEED_KEYWORDS: Array<[NeedType, string[]]> = [
  ['blanket', ['kambal', 'kammal', 'blanket', 'blankets', 'razai', 'rajai', 'quilt', 'chadar', 'thand', 'cold', 'shivering', 'kaanp']],
  ['medicine', ['dawai', 'dawa', 'davai', 'medicine', 'medical', 'doctor', 'bimar', 'beemar', 'sick', 'fever', 'bukhar', 'injured', 'chot']],
  ['food', ['khana', 'khaana', 'food', 'bhookh', 'bhook', 'bhukha', 'bhookhe', 'hungry', 'roti', 'meal', 'chai', 'tea']],
  ['shelter', ['shelter', 'rain baseras', 'rain basera', 'raat basera', 'chhat', 'roof', 'sone ki jagah']],
  ['clothing', ['kapde', 'kapda', 'clothes', 'jacket', 'sweater', 'shoes', 'joote', 'chappal', 'topi', 'socks', 'moze']],
];

const URGENCY_WORDS = [
  'urgent', 'emergency', 'turant', 'jaldi', 'abhi', 'immediately', 'asap', 'serious', 'critical',
  'shivering', 'kaanp', 'baby', 'newborn', 'infant', 'pregnant', 'elderly', 'buzurg', 'old', 'sick',
  'bimar', 'beemar', 'bukhar', 'fever', 'unconscious', 'behosh', 'bachcha', 'baccha', 'bachche', 'children',
  'injured', 'wet', 'geela', 'bheeg',
];

/** Phrases that introduce a place: English prepositions and Hindi postpositions. */
const PLACE_BEFORE = /\b(?:near|outside|at|opposite|behind|under|beside|next to|in front of)\s+(?:the\s+)?([a-z0-9\u0900-\u097F][a-z0-9\u0900-\u097F .'-]{2,60}?)(?=[,.;!?]|\s+(?:there|with|and|no|have|has|need|needs|without)\b|$)/i;
const PLACE_AFTER = /([a-z0-9\u0900-\u097F][a-z0-9\u0900-\u097F .'-]{2,60}?)\s+(?:ke aas paas|ke aas pass|ke paas|ke pass|ke pas|k paas|ke saamne|ke samne|ke peeche|ke piche|ke pichhe|ke neeche|ke niche|ke bahar|ke baahar|ke andar|ke upar|ke oopar|ke bagal|ke bagal mein|ke kinare|ke nazdeek|ke nazdik|ke najdik|ke aage|pe|par|mein|me)\b/i;

const LEADING_FILLER = new Set([...Object.keys(NUMBER_WORDS), ...PEOPLE_NOUNS, 'hai', 'hain', 'there', 'are', 'is', 'the', 'koi', 'kuch', 'yahan', 'wahan', 'and', 'aur']);

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
}

function parseCount(token: string): number | null {
  if (/^\d{1,3}$/.test(token)) return Number(token);
  return NUMBER_WORDS[token] ?? null;
}

export function extractPeople(text: string): number {
  const tokens = tokenize(text);
  // Pass 1: number immediately (or one word) before a people noun: "2 log", "teen bachche", "two old men".
  for (let i = 0; i < tokens.length; i++) {
    const n = parseCount(tokens[i]!);
    if (n === null || n <= 0) continue;
    const next = tokens.slice(i + 1, i + 3);
    if (next.some((t) => PEOPLE_NOUNS.includes(t))) {
      if ((tokens[i] === 'a' || tokens[i] === 'an') && tokens[i + 1] === 'couple') return 2;
      if ((tokens[i] === 'a' || tokens[i] === 'an') && (tokens[i + 1] === 'family' || next[0] === 'family')) return 4;
      return Math.min(n, 50);
    }
  }
  // Pass 2: "family" without a number → assume 4 (documented assumption).
  if (tokens.some((t) => t === 'family' || t === 'parivar')) return 4;
  // Pass 3: a standalone small number not followed by a time/distance unit ("10 pm", "5 min", "2 km").
  const UNITS = new Set(['am', 'pm', 'baje', 'min', 'mins', 'minute', 'minutes', 'hour', 'hours', 'ghante', 'km', 'm', 'metre', 'meter', 'meters', 'number', 'no']);
  for (let i = 0; i < tokens.length; i++) {
    if (/^\d{1,2}$/.test(tokens[i]!) && !UNITS.has(tokens[i + 1] ?? '')) return Math.min(Math.max(Number(tokens[i]), 1), 50);
  }
  return 1;
}

export function extractNeed(text: string): NeedType {
  const lower = ` ${text.toLowerCase()} `;
  for (const [need, words] of NEED_KEYWORDS) {
    if (words.some((w) => new RegExp(`\\b${w}\\b`).test(lower))) return need;
  }
  // Product focus: winter blanket drive (DECISIONS.md D-002). Unknown need defaults to blanket.
  return 'blanket';
}

export function extractUrgencyWords(text: string): string[] {
  const tokens = new Set(tokenize(text));
  return URGENCY_WORDS.filter((w) => tokens.has(w));
}

function cleanPlace(raw: string): string | null {
  const words = raw.trim().toLowerCase().split(/\s+/);
  while (words.length && (LEADING_FILLER.has(words[0]!) || /^\d+$/.test(words[0]!))) words.shift();
  const place = words.join(' ').trim();
  return place.length >= 3 ? place : null;
}

export function extractPlace(text: string): string | null {
  const after = PLACE_AFTER.exec(text);
  if (after?.[1]) {
    const p = cleanPlace(after[1]);
    if (p) return p;
  }
  const before = PLACE_BEFORE.exec(text);
  if (before?.[1]) return cleanPlace(before[1]);
  return null;
}

export function extractWithRules(input: string): ExtractedReport {
  const text = romanizeReport(input); // Devanagari (e.g. from voice transcripts) → Hinglish keywords (D-043)
  return {
    place_text: extractPlace(text),
    people: extractPeople(text),
    need: extractNeed(text),
    urgency_words: extractUrgencyWords(text),
    method: 'rules',
  };
}
