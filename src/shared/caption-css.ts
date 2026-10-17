import { fontOf, snapWeight } from "./fonts";
import { textCaseOf, type CaptionTreatment } from "./styles";

export function hexToRgba(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Text styling shared by the renderer and the in-app previews, so what you design is what renders. */
export function captionTextCss(t: CaptionTreatment, size: number): Record<string, string | number> {
  const upper = textCaseOf(t) === "upper" || t.font === "bebas";
  const effect = t.effect ?? (t.plate ? "none" : "shadow");
  const css: Record<string, string | number> = {
    fontFamily: fontOf(t.font).stack,
    fontWeight: snapWeight(t.font, t.weight),
    color: t.color,
    fontSize: size,
    lineHeight: t.font === "bebas" ? 1.04 : 1.18,
    textAlign: "center",
    letterSpacing: upper ? "0.02em" : "-0.01em",
  };
  if (effect === "shadow") css.textShadow = `0 ${(size * 0.05).toFixed(1)}px ${(size * 0.3).toFixed(1)}px rgba(0,0,0,0.6), 0 0 ${(size * 0.08).toFixed(1)}px rgba(0,0,0,0.75)`;
  if (effect === "outline") {
    css.WebkitTextStroke = `${Math.max(2, size * 0.09).toFixed(1)}px ${t.outlineColor ?? "#000000"}`;
    css.paintOrder = "stroke fill";
  }
  return css;
}

export function captionBoxCss(t: CaptionTreatment, size: number, kind: "word" | "phrase"): Record<string, string | number> {
  return {
    background: t.plate ? hexToRgba(t.plate, t.plateOpacity) : "transparent",
    padding: kind === "word" ? `${size * 0.18}px ${size * 0.42}px` : `${size * 0.28}px ${size * 0.5}px`,
    borderRadius: size * (kind === "word" ? 0.22 : 0.3),
  };
}
