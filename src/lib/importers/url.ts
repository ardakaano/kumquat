import dns from "node:dns/promises";
import net from "node:net";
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

const UA = "FrameflowBot/0.1 (+local article importer; respects robots.txt)";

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
      if (key === "user-agent") applies = m[2].trim() === "*" || /frameflow/i.test(m[2]);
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

export async function fetchArticle(rawUrl: string): Promise<ExtractedUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new UrlImportError("That does not look like a valid URL.", false);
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
      throw new UrlImportError(`The site restricts access to this page (HTTP ${res.status}). Frameflow does not bypass paywalls or logins. Paste the text manually instead.`);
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
