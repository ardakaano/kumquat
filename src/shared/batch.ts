import { parseCsv } from "./csv";
import { countWords } from "./script";
import { STYLE_PRESETS } from "./styles";
import { CAPTION_STYLES, FORMATS, LANGUAGES, STYLE_IDS, type CaptionStyle, type Format, type InputMode, type Language, type StyleId } from "./types";

export const BATCH_MAX_ROWS = 100;
export const BATCH_MODES = ["script", "topic", "url"] as const;

export interface BatchRow {
  line: number;
  title: string;
  mode: Extract<InputMode, "script" | "topic" | "url">;
  source: string;
  language: Language;
  style: StyleId;
  durationSeconds: number;
  format: Format;
  captionStyle: CaptionStyle;
  voiceId: string;
  demo: boolean | null;
  keepScript: boolean | null;
  hookTitle: boolean;
  music: boolean;
}

export interface BatchRowIssue {
  line: number;
  message: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");
const truthy = (v: string) => ["1", "true", "yes", "y", "evet", "on"].includes(v.trim().toLowerCase());
const falsy = (v: string) => ["0", "false", "no", "n", "hayir", "hayır", "off"].includes(v.trim().toLowerCase());

const LANGUAGE_ALIASES: Record<string, Language> = { tr: "tr", turkish: "tr", turkce: "tr", türkçe: "tr", en: "en", english: "en", ingilizce: "en" };

export interface StyleChoice {
  id: StyleId;
  name: string;
}

const BUILTIN_CHOICES: StyleChoice[] = STYLE_IDS.map((id) => ({ id, name: STYLE_PRESETS[id].name }));

function styleFrom(v: string, styles: StyleChoice[]): StyleId | null {
  const n = norm(v);
  const byId = styles.find((s) => s.id === n.replace(/_/g, "-") || s.id.replace(/-/g, "_") === n);
  if (byId) return byId.id;
  return styles.find((s) => norm(s.name) === n)?.id ?? null;
}

export const REQUIRED_COLUMNS = ["title", "mode", "source_or_text", "language", "style", "duration_seconds"] as const;

export interface BatchDefaults {
  language: Language;
  style: StyleId;
  format: Format;
  captionStyle: CaptionStyle;
  durationSeconds: number;
}

/** `styles` lists every style a row may name (built-in and user-added), by id or by name. */
export function parseBatchCsv(text: string, defaults: BatchDefaults, styles: StyleChoice[] = BUILTIN_CHOICES): { rows: BatchRow[]; issues: BatchRowIssue[]; columns: string[] } {
  const table = parseCsv(text);
  const issues: BatchRowIssue[] = [];
  if (table.length < 2) return { rows: [], issues: [{ line: 1, message: "The CSV needs a header row and at least one data row." }], columns: [] };
  const header = table[0].map(norm);
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { rows: [], issues: [{ line: 1, message: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.` }], columns: header };
  if (table.length - 1 > BATCH_MAX_ROWS) issues.push({ line: 1, message: `A batch holds at most ${BATCH_MAX_ROWS} rows; only the first ${BATCH_MAX_ROWS} are read.` });

  const col = (cells: string[], name: string) => {
    const i = header.indexOf(name);
    return i >= 0 ? (cells[i] ?? "").trim() : "";
  };
  const rows: BatchRow[] = [];
  table.slice(1, BATCH_MAX_ROWS + 1).forEach((cells, idx) => {
    const line = idx + 2;
    const fail = (message: string) => issues.push({ line, message });
    const title = col(cells, "title");
    const mode = norm(col(cells, "mode"));
    const source = col(cells, "source_or_text");
    if (!BATCH_MODES.includes(mode as never)) {
      fail(["document", "audio"].includes(mode) ? `Mode “${mode}” needs a file upload, so it cannot run from a CSV. Use New Video for it.` : `Unknown mode “${mode}”. Use script, topic or url.`);
      return;
    }
    const langRaw = col(cells, "language").toLowerCase();
    if (!langRaw) return fail("language is empty. Set tr or en on every row; the language is never assumed.");
    const language = LANGUAGE_ALIASES[langRaw];
    if (!language || !LANGUAGES.includes(language)) return fail(`Unknown language “${langRaw}”. Use tr or en.`);
    const styleRaw = col(cells, "style");
    const style = styleRaw ? styleFrom(styleRaw, styles) : defaults.style;
    if (!style) return fail(`Unknown style “${styleRaw}”. Use one of: ${styles.map((s) => s.id).join(", ")}.`);
    const durRaw = col(cells, "duration_seconds");
    const dur = durRaw ? Number(durRaw) : defaults.durationSeconds;
    if (!Number.isFinite(dur) || dur < 10 || dur > 300) return fail(`duration_seconds must be between 10 and 300 (got “${durRaw}”).`);
    if (!source) return fail("source_or_text is empty.");
    if (mode === "script" && countWords(source) < 8) return fail("A script needs at least 8 words.");
    if (mode === "url") {
      try {
        const u = new URL(source);
        if (!["http:", "https:"].includes(u.protocol)) throw new Error("scheme");
      } catch {
        return fail("source_or_text must be a full http(s) URL for mode url.");
      }
    }
    const formatRaw = col(cells, "format");
    const format = formatRaw ? (FORMATS.find((f) => f === formatRaw) ?? null) : defaults.format;
    if (!format) return fail(`format must be 9:16 or 16:9 (got “${formatRaw}”).`);
    const capRaw = norm(col(cells, "caption_style"));
    const captionStyle = capRaw ? (CAPTION_STYLES.find((c) => c === capRaw) ?? null) : defaults.captionStyle;
    if (!captionStyle) return fail(`caption_style must be one of: ${CAPTION_STYLES.join(", ")}.`);
    const demoRaw = col(cells, "demo");
    const keepRaw = col(cells, "keep_script");
    rows.push({
      line,
      title: title || (mode === "script" ? source.split(/\s+/).slice(0, 8).join(" ") : source.slice(0, 60)),
      mode: mode as BatchRow["mode"],
      source,
      language,
      style,
      durationSeconds: Math.round(dur),
      format,
      captionStyle,
      voiceId: col(cells, "voice_id"),
      demo: demoRaw ? (truthy(demoRaw) ? true : falsy(demoRaw) ? false : null) : null,
      keepScript: keepRaw ? (truthy(keepRaw) ? true : falsy(keepRaw) ? false : null) : null,
      hookTitle: truthy(col(cells, "hook_title")),
      music: truthy(col(cells, "music")),
    });
  });
  return { rows, issues, columns: header };
}
