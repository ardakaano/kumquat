const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

interface Face {
  family: string;
  file: string;
  range: string;
  weight?: string;
  style?: string;
}

const FACES: Face[] = [
  { family: "Inter", file: "inter-latin-wght-normal.woff2", range: LATIN, weight: "100 900" },
  { family: "Inter", file: "inter-latin-ext-wght-normal.woff2", range: LATIN_EXT, weight: "100 900" },
];

const cache = new Map<string, Promise<void>>();

/** Loads the bundled caption fonts from `${baseUrl}/fonts`. Works in the Player and in headless renders. */
export function loadFonts(baseUrl: string): Promise<void> {
  const hit = cache.get(baseUrl);
  if (hit) return hit;
  const p = Promise.all(
    FACES.map(async (f) => {
      const face = new FontFace(f.family, `url(${baseUrl}/fonts/${f.file}) format("woff2")`, {
        weight: f.weight,
        style: f.style ?? "normal",
        unicodeRange: f.range,
      });
      await face.load();
      document.fonts.add(face);
    }),
  ).then(() => undefined);
  cache.set(baseUrl, p);
  p.catch(() => cache.delete(baseUrl));
  return p;
}

export const SANS = 'Inter, -apple-system, "Helvetica Neue", Arial, sans-serif';
