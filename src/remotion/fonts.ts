import { ALL_FONT_FILES } from "../shared/fonts";

const cache = new Map<string, Promise<void>>();

/** Loads the bundled caption fonts from `${baseUrl}/fonts`. Works in the Player, the app and headless renders. */
export function loadFonts(baseUrl: string): Promise<void> {
  const hit = cache.get(baseUrl);
  if (hit) return hit;
  const p = Promise.all(
    ALL_FONT_FILES.map(async (f) => {
      const face = new FontFace(f.family, `url(${baseUrl}/fonts/${f.file}) format("woff2")`, { weight: f.weight, style: "normal", unicodeRange: f.range });
      await face.load();
      document.fonts.add(face);
    }),
  ).then(() => undefined);
  cache.set(baseUrl, p);
  p.catch(() => cache.delete(baseUrl));
  return p;
}

export const SANS = 'Inter, -apple-system, "Helvetica Neue", Arial, sans-serif';
