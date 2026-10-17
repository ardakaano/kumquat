import type { Language, StyleId } from "./types";

export interface SampleScript {
  id: string;
  language: Language;
  title: string;
  style: StyleId;
  script: string;
}

export const SAMPLE_SCRIPTS: SampleScript[] = [
  {
    id: "printing-press-en",
    language: "en",
    title: "The Machine That Rewired Europe",
    style: "sketchy-halftone",
    script: `In the 1450s, a goldsmith in Mainz named Johannes Gutenberg did something quietly radical. He built a machine that could copy words faster than any scribe alive.

[pause] Before it, a single book took months of patient handwork, and only monasteries and the wealthy could afford one. Within fifty years, millions of books were in circulation. Ideas began to travel faster than armies.

Scholars could compare notes across borders, and ordinary readers could judge arguments for themselves. Power that once depended on controlling the page began to slip away.

The printing press did not just make books cheaper. It changed who was allowed to think in public.

[whispers] And every era since has had to answer the same question: what happens when words become free to move?`,
  },
  {
    id: "muteferrika-tr",
    language: "tr",
    title: "İstanbul'da İlk Matbaa",
    style: "vintage-engraving",
    script: `1727 yılında İstanbul'da, İbrahim Müteferrika adında bir adam padişahtan bir izin aldı: Osmanlı Türkçesiyle kitap basacak bir matbaa kurmak.

Elle çoğaltılan kitapların yüzyıllardır hüküm sürdüğü bir şehirde bu, sessiz ama cesur bir adımdı.

İlk basılan eserlerden biri bir sözlüktü; kelimelerin kendisi artık çoğaltılabiliyordu.

Matbaa hemen her şeyi değiştirmedi. Yine de fikirlerin, haritaların ve bilginin daha geniş bir okuyucuya ulaşmasının yolunu açtı.

Bazen bir toplumun yönünü büyük ihtilaller değil, küçük bir atölyede dizilen harfler değiştirir.`,
  },
];

export function sampleFor(language: Language) {
  return SAMPLE_SCRIPTS.find((s) => s.language === language) ?? SAMPLE_SCRIPTS[0];
}
