import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentKind, extractDocument } from "@/lib/importers/document";

function docx(paragraphs: string[]) {
  const body = paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
      "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
      "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
    }),
  );
}

function pdf(text: string | null) {
  const content = text ? `BT /F1 18 Tf 72 700 Td (${text}) Tj ET` : "";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

describe("document importer", () => {
  it("recognises the four supported types", () => {
    expect(["a.md", "b.txt", "c.PDF", "d.docx", "e.png", "f"].map(documentKind)).toEqual(["md", "txt", "pdf", "docx", null, null]);
  });
  it("extracts .txt and strips markdown from .md", async () => {
    const t = await extractDocument("note.txt", Buffer.from("\uFEFFPlain text with İstanbul and ğüşıöç.\r\n\r\nSecond paragraph."));
    expect(t.text).toBe("Plain text with İstanbul and ğüşıöç.\n\nSecond paragraph.");
    expect(t.words).toBe(8);
    const m = await extractDocument("note.md", Buffer.from("# Title\n\nSome **bold** text and a [link](https://x.y).\n\n- item one\n- item two"));
    expect(m.text).toBe("Title\n\nSome bold text and a link.\n\nitem one\nitem two");
  });
  it("extracts .docx paragraphs", async () => {
    const d = await extractDocument("brief.docx", docx(["First paragraph of the brief.", "Second paragraph with more words."]));
    expect(d.text).toContain("First paragraph of the brief.");
    expect(d.text).toContain("Second paragraph with more words.");
    expect(d.warnings).toEqual([]);
  });
  it("extracts selectable PDF text and flags image-only PDFs instead of pretending", async () => {
    const withText = await extractDocument("a.pdf", pdf("Hello selectable PDF text for the narration draft"));
    expect(withText.text).toContain("Hello selectable PDF text");
    expect(withText.pages).toBe(1);
    expect(withText.warnings).toEqual([]);
    const empty = await extractDocument("scan.pdf", pdf(null));
    expect(empty.text).toBe("");
    expect(empty.warnings.join(" ")).toMatch(/OCR/);
  });
  it("rejects unsupported types and oversized files", async () => {
    await expect(extractDocument("a.exe", Buffer.from("x"))).rejects.toThrow(/Unsupported/);
    await expect(extractDocument("a.txt", Buffer.alloc(21 * 1024 * 1024))).rejects.toThrow(/20 MB/);
  });
});

describe("URL importer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  const article = `<html><head><title>The Long Read</title></head><body><nav>menu menu</nav><article><h1>The Long Read</h1>${Array.from({ length: 14 }, (_, i) => `<p>Paragraph ${i} explains how the printing press changed the way people shared ideas across Europe in the fifteenth century, with enough words to count as a real article.</p>`).join("")}</article></body></html>`;

  async function withPublicDns() {
    vi.doMock("node:dns/promises", () => {
      const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
      return { default: { lookup }, lookup };
    });
    return import("@/lib/importers/url");
  }

  it("refuses local and private addresses", async () => {
    const { fetchArticle } = await import("@/lib/importers/url");
    for (const u of ["http://localhost:3000/x", "http://127.0.0.1/x", "http://10.0.0.5/x", "http://192.168.1.2/x", "http://169.254.169.254/latest", "http://[::1]/x", "file:///etc/passwd"]) {
      await expect(fetchArticle(u)).rejects.toThrow(/private|Only http|Local/i);
    }
    await expect(fetchArticle("not a url")).rejects.toThrow(/valid URL/);
  });

  it("extracts article text from a public page and shows the original URL", async () => {
    const { fetchArticle } = await withPublicDns();
    vi.spyOn(globalThis, "fetch").mockImplementation((async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /private", { status: 200 });
      return new Response(article, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }) as typeof fetch);
    const out = await fetchArticle("https://news.example.com/story");
    expect(out.url).toBe("https://news.example.com/story");
    expect(out.title).toBe("The Long Read");
    expect(out.words).toBeGreaterThan(150);
    expect(out.text).not.toMatch(/menu menu/);
  });

  it("does not bypass paywalls or robots.txt and tells the user to paste instead", async () => {
    const { fetchArticle } = await withPublicDns();
    const spy = vi.spyOn(globalThis, "fetch");
    spy.mockImplementation((async (input: string | URL | Request) => (String(input).endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("Subscribe", { status: 402 }))) as typeof fetch);
    await expect(fetchArticle("https://paywalled.example.com/a")).rejects.toThrow(/paywall|restricts access/i);
    spy.mockImplementation((async (input: string | URL | Request) => (String(input).endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /", { status: 200 }) : new Response(article, { status: 200, headers: { "content-type": "text/html" } }))) as typeof fetch);
    await expect(fetchArticle("https://blocked.example.com/a")).rejects.toThrow(/robots\.txt/);
  });
});
