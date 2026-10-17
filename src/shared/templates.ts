import type { CaptionStyle, Format, InputMode, Language, StyleId } from "./types";

export interface Template {
  id: string;
  name: string;
  description: string;
  mode: InputMode;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  captionStyle: CaptionStyle;
  hookTitle: boolean;
}

export const TEMPLATES: Template[] = [
  { id: "history-60", name: "History explainer", description: "A calm, engraved look for dates, places and turning points. Classic subtitles that stay out of the way.", mode: "script", language: "en", style: "vintage-engraving", format: "9:16", targetSeconds: 60, captionStyle: "classic", hookTitle: true },
  { id: "cultural-45-tr", name: "Kültür hikâyesi", description: "Elle çizilmiş, yarım ton noktalı bir anlatım. Türkçe, 45 saniye, cümle bazlı vurgulu altyazı.", mode: "script", language: "tr", style: "sketchy-halftone", format: "9:16", targetSeconds: 45, captionStyle: "phrase", hookTitle: true },
  { id: "commentary-30", name: "Sharp commentary", description: "Bold two-ink risograph and one word at a time. Short, opinionated, built to be rewatched.", mode: "script", language: "en", style: "risograph-editorial", format: "9:16", targetSeconds: 30, captionStyle: "word", hookTitle: false },
  { id: "explainer-90", name: "Quiet explainer", description: "Flat shapes and a restrained palette for longer, step-by-step explanations.", mode: "script", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 90, captionStyle: "phrase", hookTitle: false },
  { id: "article-60", name: "Article to video", description: "Paste a public article link and review a narration draft before anything is generated.", mode: "url", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 60, captionStyle: "auto", hookTitle: true },
  { id: "landscape-60", name: "Landscape essay", description: "16:9 for desktop and YouTube. Same scene-based editing, wider frame.", mode: "script", language: "en", style: "vintage-engraving", format: "16:9", targetSeconds: 60, captionStyle: "classic", hookTitle: true },
];

export function templateById(id: string | null | undefined) {
  return TEMPLATES.find((t) => t.id === id);
}
