import dns from "node:dns/promises";
import net from "node:net";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { normalizeScript, countWords } from "@/shared/script";

export interface ExtractedUrl {
  url: string;
  title: string;
  text: string;
  excerpt: string;
  words: number;
  warnings: string[];
}

export class UrlImportError extends Error {
  constructor(
    message: string,
    public readonly manualPasteHint = true,
  ) {
    super(message);
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}

async function assertPublicHost(url: URL) {
  if (!["http:", "https:"].includes(url.protocol)) throw new UrlImportError("Only http(s) URLs can be imported.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new UrlImportError("Local and private addresses cannot be imported.");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new UrlImportError(`Could not resolve ${host}.`);
  if (addrs.some((a) => isPrivateIp(a.address))) throw new UrlImportError("Local and private addresses cannot be imported.");
}

const UA = "KumquatBot/0.1 (+local article importer; respects robots.txt)";

async function robotsAllows(url: URL, signal: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(new URL("/robots.txt", url.origin), { headers: { "user-agent": UA }, signal, redirect: "error" });
    if (!res.ok) return true;
    const lines = (await res.text()).split(/\r?\n/);
    let applies = false;
    const disallow: string[] = [];
    const allow: string[] = [];
    for (const raw of lines) {
      const line = raw.replace(/#.*/, "").trim();
      const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
      if (!m) continue;
      const key = m[1].toLowerCase();
      if (key === "user-agent") applies = m[2].trim() === "*" || /kumquat/i.test(m[2]);
      else if (applies && key === "disallow" && m[2].trim()) disallow.push(m[2].trim());
      else if (applies && key === "allow" && m[2].trim()) allow.push(m[2].trim());
    }
    const path = url.pathname + url.search;
    const longest = (rules: string[]) => rules.filter((r) => path.startsWith(r.replace(/\*$/, ""))).sort((a, b) => b.length - a.length)[0]?.length ?? -1;
    return longest(allow) >= longest(disallow);
  } catch {
    return true;
  }
}

import { existsSync } from "node:fs";

function resolveYtDlp(): string {
  const candidates = [
    process.env.YTDLP_PATH,
    "/Library/Frameworks/Python.framework/Versions/3.12/bin/yt-dlp",
    "/opt/homebrew/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
    "yt-dlp",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (c === "yt-dlp") return c;
    if (existsSync(c)) return c;
  }
  return "yt-dlp";
}

function isYouTubeHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return h === "youtube.com" || h === "youtu.be" || h === "m.youtube.com" || h.endsWith(".youtube.com") || h === "youtube-nocookie.com";
}

function isInstagramHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  return h === "instagram.com" || h === "instagr.am";
}

function isTikTokHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  return h === "tiktok.com" || h.endsWith(".tiktok.com");
}

function pickCaptionLang(available: string[], requested?: string): string | null {
  if (!available.length) return null;
  const req = (requested ?? "").toLowerCase().split("-")[0];
  if (requested && available.includes(requested)) return requested;
  if (requested) {
    const found = available.find((k) => k.toLowerCase().startsWith(req));
    if (found) return found;
  }
  if (available.includes("en")) return "en";
  const enLike = available.find((k) => k.toLowerCase().startsWith("en"));
  if (enLike) return enLike;
  if (available.includes("tr")) return "tr";
  const trLike = available.find((k) => k.toLowerCase().startsWith("tr"));
  if (trLike) return trLike;
  return available[0];
}

async function fetchYouTube(rawUrl: string, language?: string): Promise<ExtractedUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new UrlImportError("That does not look like a valid URL.", false);
  }
  await assertPublicHost(url);

  let meta: Record<string, unknown>;
  try {
    const out = execFileSync(resolveYtDlp(), ["--dump-json", "--no-playlist", "--js-runtimes", "node", "--extractor-args", "youtube:player_client=android", url.toString()], {
      timeout: 60000,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    meta = JSON.parse(out) as Record<string, unknown>;
  } catch (e) {
    throw new UrlImportError(`Could not read YouTube metadata: ${e instanceof Error ? e.message : String(e)}`);
  }

  const title = String(meta.title ?? "").trim();
  const description = String(meta.description ?? "").trim();
  const auto = (meta.automatic_captions ?? {}) as Record<string, unknown>;
  const subs = (meta.subtitles ?? {}) as Record<string, unknown>;
  const available = [...new Set([...Object.keys(subs), ...Object.keys(auto)])];
  const lang = pickCaptionLang(available, language);

  const warnings: string[] = [];
  let transcript = "";

  if (lang) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kumquat-yt-"));
    try {
      execFileSync(
        resolveYtDlp(),
        [
          "--skip-download",
          "--write-subs",
          "--write-auto-subs",
          "--sub-format",
          "json3",
          "--sub-langs",
          lang,
          "--js-runtimes",
          "node",
          "--extractor-args",
          "youtube:player_client=android",
          "-o",
          "%(id)s.%(ext)s",
          url.toString(),
        ],
        { cwd: tmp, timeout: 120000, encoding: "utf8" },
      );
      const files = fs.readdirSync(tmp).filter((f) => f.endsWith(".json3"));
      if (files.length) {
        const data = JSON.parse(fs.readFileSync(path.join(tmp, files[0]), "utf8")) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
        const lines: string[] = [];
        let prev = "";
        for (const ev of data.events ?? []) {
          const txt = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\n/g, " ").trim();
          if (!txt) continue;
          if (txt === prev) continue;
          if (prev && txt.startsWith(prev) && lines.length) {
            lines[lines.length - 1] = txt;
          } else {
            lines.push(txt);
          }
          prev = txt;
        }
        transcript = normalizeScript(lines.join(" "));
      } else {
        warnings.push("Caption download produced no file; using description only.");
      }
    } catch {
      warnings.push("Could not download captions; using description only.");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    warnings.push("No captions available for this video; using title and description only.");
  }

  let text = transcript || description || title;
  text = normalizeScript(text);
  if (!transcript) warnings.push("Transcript unavailable; the generated script will be based on the video description.");
  const words = countWords(text);
  if (words < 40) warnings.push("Very little text was extracted; paste a transcript manually if needed.");

  return {
    url: url.toString(),
    title,
    text,
    excerpt: (transcript || description).slice(0, 280).trim(),
    words,
    warnings,
  };
}

async function fetchSocialVideo(rawUrl: string, language?: string): Promise<ExtractedUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new UrlImportError("That does not look like a valid URL.", false);
  }
  await assertPublicHost(url);

  let meta: Record<string, unknown>;
  try {
    const out = execFileSync(resolveYtDlp(), ["--dump-json", "--no-playlist", url.toString()], {
      timeout: 60000,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    meta = JSON.parse(out) as Record<string, unknown>;
  } catch (e) {
    throw new UrlImportError(`Could not read video metadata: ${e instanceof Error ? e.message : String(e)}`);
  }

  const title = String(meta.title ?? "").trim();
  const description = String(meta.description ?? "").trim();
  const auto = (meta.automatic_captions ?? {}) as Record<string, unknown>;
  const subs = (meta.subtitles ?? {}) as Record<string, unknown>;
  const available = [...new Set([...Object.keys(subs), ...Object.keys(auto)])];
  const lang = pickCaptionLang(available, language);

  const warnings: string[] = [];
  let transcript = "";

  if (lang) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kumquat-social-"));
    try {
      execFileSync(
        resolveYtDlp(),
        [
          "--skip-download",
          "--write-subs",
          "--write-auto-subs",
          "--sub-format",
          "json3",
          "--sub-langs",
          lang,
          "-o",
          "%(id)s.%(ext)s",
          url.toString(),
        ],
        { cwd: tmp, timeout: 120000, encoding: "utf8" },
      );
      const files = fs.readdirSync(tmp).filter((f) => f.endsWith(".json3"));
      if (files.length) {
        const data = JSON.parse(fs.readFileSync(path.join(tmp, files[0]), "utf8")) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
        const lines: string[] = [];
        let prev = "";
        for (const ev of data.events ?? []) {
          const txt = (ev.segs ?? []).map((s) => s.utf8 ?? "").join("").replace(/\\n/g, " ").trim();
          if (!txt) continue;
          if (txt === prev) continue;
          if (prev && txt.startsWith(prev) && lines.length) {
            lines[lines.length - 1] = txt;
          } else {
            lines.push(txt);
          }
          prev = txt;
        }
        transcript = normalizeScript(lines.join(" "));
      } else {
        warnings.push("Caption download produced no file; using the video description only.");
      }
    } catch {
      warnings.push("Could not download captions; using the video description only.");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    warnings.push("No captions available for this video; using the video description only.");
  }

  let text = transcript || description || title;
  text = normalizeScript(text);
  if (!transcript) warnings.push("Transcript unavailable; the generated script will be based on the video description.");
  const words = countWords(text);
  if (words < 40) warnings.push("Very little text was extracted; paste a transcript manually if needed.");

  return {
    url: url.toString(),
    title,
    text,
    excerpt: (transcript || description).slice(0, 280).trim(),
    words,
    warnings,
  };
}

export async function fetchArticle(rawUrl: string, language?: string): Promise<ExtractedUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new UrlImportError("That does not look like a valid URL.", false);
  }
  if (isYouTubeHost(url.hostname)) {
    return fetchYouTube(rawUrl, language);
  }
  if (isInstagramHost(url.hostname) || isTikTokHost(url.hostname)) {
    return fetchSocialVideo(rawUrl, language);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    await assertPublicHost(url);
    if (!(await robotsAllows(url, controller.signal))) {
      throw new UrlImportError("The site's robots.txt asks automated tools not to fetch this page. Paste the text manually instead.");
    }
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" }, redirect: "manual", signal: controller.signal });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = new URL(res.headers.get("location")!, url);
        await assertPublicHost(url);
        continue;
      }
      break;
    }
    if (!res) throw new UrlImportError("No response from the site.");
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      throw new UrlImportError(`The site restricts access to this page (HTTP ${res.status}). Kumquat does not bypass paywalls or logins. Paste the text manually instead.`);
    }
    if (!res.ok) throw new UrlImportError(`The site responded with HTTP ${res.status}.`);
    const type = res.headers.get("content-type") ?? "";
    if (!/html|xml/.test(type)) throw new UrlImportError(`Expected a web page but received ${type || "unknown content"}.`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 6 * 1024 * 1024) throw new UrlImportError("The page is larger than 6 MB.");
    const { document } = parseHTML(buf.toString("utf8"));
    const article = new Readability(document as unknown as Document).parse();
    const text = normalizeScript(article?.textContent ?? "");
    const warnings: string[] = [];
    if (!article || countWords(text) < 80) {
      throw new UrlImportError("Could not find article text on that page (it may be behind a login, paywall or need JavaScript). Paste the text manually instead.");
    }
    if (/subscribe to (continue|read)|sign in to (continue|read)|already a subscriber/i.test(text.slice(0, 1500)) && countWords(text) < 300) {
      warnings.push("This looks like a paywall teaser; only the visible part was extracted.");
    }
    return { url: url.toString(), title: (article.title ?? "").trim(), text, excerpt: (article.excerpt ?? "").trim(), words: countWords(text), warnings };
  } catch (e) {
    if (e instanceof UrlImportError) throw e;
    if ((e as { name?: string }).name === "AbortError") throw new UrlImportError("The site took too long to respond (15s).");
    throw new UrlImportError(`Could not fetch the page: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}
