import type { ScriptProvider } from "../providers/types";

const LANG_NAME: Record<string, string> = { tr: "Turkish", en: "English" };

/** Translates text with whichever writing provider Settings selects (Anthropic or OpenRouter), one chunk per call. */
export async function translateText(provider: ScriptProvider, text: string, target: "tr" | "en", signal?: AbortSignal): Promise<string> {
  if (!provider.translate) throw new Error(`${provider.id} cannot translate text.`);
  const translate = provider.translate.bind(provider);

  // Chunk to stay within output limits.
  const chunks: string[] = [];
  const MAX = 3000;
  let buf = "";
  for (const para of text.split(/\n\n+/)) {
    if ((buf + "\n\n" + para).length > MAX && buf) {
      chunks.push(buf.trim());
      buf = para;
    } else {
      buf = buf ? buf + "\n\n" + para : para;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  if (!chunks.length) return text;

  const out: string[] = [];
  for (const chunk of chunks) {
    const res = await translate({ text: chunk, target, signal });
    const t = res.text.trim();
    if (!t) throw new Error(`${LANG_NAME[target] ?? target} translation came back empty.`);
    out.push(t);
  }
  return out.join("\n\n");
}
