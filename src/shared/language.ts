import type { Language } from "./types";

const TR_STOP = new Set(["ve", "bir", "bu", "için", "ile", "gibi", "ama", "daha", "çok", "olarak", "da", "de", "ki", "mi", "ne", "ise", "her", "kadar", "sonra", "en", "olan", "var", "yine", "ancak", "bazen"]);
const EN_STOP = new Set(["the", "and", "of", "to", "in", "is", "that", "for", "with", "as", "was", "it", "are", "on", "this", "but", "not", "from", "by", "an", "be", "his", "which", "had", "or"]);

export interface LanguageGuess {
  lang: Language | null;
  confidence: number;
}

/** Cheap local guess between Turkish and English. Returns null when the text is too short or unclear. */
export function detectLanguage(text: string): LanguageGuess {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 8) return { lang: null, confidence: 0 };
  const letters = words.join("").length;
  const trChars = (text.match(/[çğıöşüÇĞİÖŞÜ]/g) ?? []).length;
  const diacritics = trChars / Math.max(1, letters);
  let tr = 0;
  let en = 0;
  for (const w of words) {
    if (TR_STOP.has(w)) tr++;
    if (EN_STOP.has(w)) en++;
  }
  const trScore = tr / words.length + diacritics * 6;
  const enScore = en / words.length;
  if (Math.max(trScore, enScore) < 0.04) return { lang: null, confidence: 0 };
  const lang: Language = trScore > enScore ? "tr" : "en";
  const hi = Math.max(trScore, enScore);
  const lo = Math.min(trScore, enScore);
  return { lang, confidence: Math.min(1, (hi - lo) / hi) };
}

/** A warning when the text clearly looks like the other language. Never blocks; the user decides. */
export function languageMismatch(text: string, chosen: Language): string | null {
  const g = detectLanguage(text);
  if (!g.lang || g.lang === chosen || g.confidence < 0.45) return null;
  const name = { tr: "Turkish", en: "English" } as const;
  return `This text looks ${name[g.lang]}, but ${name[chosen]} is selected. The voice would read it with the wrong pronunciation.`;
}
