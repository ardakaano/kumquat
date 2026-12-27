import Anthropic from "@anthropic-ai/sdk";

const LANG_NAME: Record<string, string> = { tr: "Turkish", en: "English" };

export async function translateText(
  text: string,
  target: "tr" | "en",
  model: string,
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set.");
  const client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 0 });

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
    const msg = await client.messages.create({
      model,
      max_tokens: 4096,
      messages: [
        {
          role: "user",
          content: `Translate the following text to ${LANG_NAME[target] ?? target}. Preserve meaning, tone and paragraph structure. Return only the translated text, no explanations.\n\n${chunk}`,
        },
      ],
    });
    const t = msg.content
      .filter((b) => b.type === "text")
      .map((b) => (b as { type: "text"; text: string }).text)
      .join("")
      .trim();
    if (!t) throw new Error("Claude returned an empty translation.");
    out.push(t);
  }
  return out.join("\n\n");
}