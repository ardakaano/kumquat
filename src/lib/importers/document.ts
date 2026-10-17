import mammoth from "mammoth";
import { cleanSourceText, countWords, normalizeScript } from "@/shared/script";

export interface ExtractedDocument {
  text: string;
  kind: "md" | "txt" | "pdf" | "docx";
  words: number;
  pages?: number;
  warnings: string[];
}

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

export function documentKind(name: string): ExtractedDocument["kind"] | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "txt") return "txt";
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  return null;
}

export async function extractDocument(name: string, bytes: Buffer): Promise<ExtractedDocument> {
  const kind = documentKind(name);
  if (!kind) throw new Error("Unsupported file type. Use .md, .txt, .pdf or .docx.");
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error("Document is larger than 20 MB.");
  const warnings: string[] = [];
  let text = "";
  let pages: number | undefined;

  if (kind === "txt" || kind === "md") {
    text = bytes.toString("utf8").replace(/^\uFEFF/, "");
    if (kind === "md") text = cleanSourceText(text);
  } else if (kind === "docx") {
    const res = await mammoth.extractRawText({ buffer: bytes });
    text = res.value;
    for (const m of res.messages.slice(0, 5)) warnings.push(`DOCX: ${m.message}`);
  } else {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const res = await extractText(pdf, { mergePages: true });
    text = Array.isArray(res.text) ? res.text.join("\n") : res.text;
    pages = res.totalPages;
    const perPage = pages ? text.trim().length / pages : text.trim().length;
    if (text.trim().length === 0 || perPage < 40) {
      warnings.push("This PDF contains little or no selectable text. It looks image-only (scanned). OCR is not supported yet, so no narration can be extracted from it.");
    }
  }

  text = normalizeScript(text);
  return { text, kind, words: countWords(text), pages, warnings };
}
