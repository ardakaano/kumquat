import { artKindOf, getPreset, type StylePreset } from "./styles";
import type { StyleId } from "./types";

type Role = "ink" | "accent" | "accent2" | "muted" | "paper";
type Layer = "sun" | "far" | "mid" | "near" | "subject" | "detail";

interface Shape {
  layer: Layer;
  d: string;
  bbox: [number, number, number, number];
  tone: number;
  role: Role;
}

function rngFrom(seed: number) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => Number(n.toFixed(1));

function circlePath(cx: number, cy: number, r: number) {
  return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
}

function rectPath(x: number, y: number, w: number, h: number) {
  return `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
}

function hill(rng: () => number, W: number, baseY: number, amp: number, bottom: number, freq = 1.4) {
  const phase = rng() * Math.PI * 2;
  const phase2 = rng() * Math.PI * 2;
  const pts: string[] = [];
  const steps = 28;
  let minY = baseY;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * W;
    const y = baseY - amp * (0.5 + 0.35 * Math.sin((i / steps) * Math.PI * 2 * freq + phase) + 0.15 * Math.sin((i / steps) * Math.PI * 5.2 + phase2));
    minY = Math.min(minY, y);
    pts.push(`${f(x)} ${f(y)}`);
  }
  return { d: `M0 ${f(bottom)}L${pts.join("L")}L${f(W)} ${f(bottom)}Z`, bbox: [0, minY, W, bottom - minY] as [number, number, number, number] };
}

type Motif = "horizon" | "city" | "mountains" | "waves" | "arch" | "portrait";

const MOTIF_KEYWORDS: [Motif, RegExp][] = [
  ["city", /\b(city|street|town|market|skyline|building|istanbul|şehir|kent|sokak|pazar|bina)/i],
  ["mountains", /\b(mountain|peak|summit|alps?|caravan|road|silk|dağ|yol|kervan)/i],
  ["waves", /\b(sea|ocean|ship|boat|harbou?r|port|river|bosphorus|deniz|gemi|liman|nehir|boğaz)/i],
  ["arch", /\b(door|gate|arch|temple|library|church|mosque|workshop|press|book|page|kapı|kütüphane|atölye|matbaa|kitap|sayfa)/i],
  ["portrait", /\b(portrait|face|scholar|printer|man|woman|person|adam|kadın|portre|yüz|âlim|usta)/i],
];

export function pickMotif(prompt: string, rng: () => number): Motif {
  for (const [m, re] of MOTIF_KEYWORDS) if (re.test(prompt)) return m;
  const all: Motif[] = ["horizon", "city", "mountains", "waves", "arch", "portrait"];
  return all[Math.floor(rng() * all.length)];
}

function compose(motif: Motif, rng: () => number, W: number, H: number): Shape[] {
  const A = H * 0.78;
  const shapes: Shape[] = [];
  const push = (s: Shape) => shapes.push(s);
  const sunR = Math.min(W, A) * (0.13 + rng() * 0.1);
  const sunX = W * (0.25 + rng() * 0.5);
  const sunY = A * (0.2 + rng() * 0.18);

  const sun = (role: Role = "accent") =>
    push({ layer: "sun", d: circlePath(sunX, sunY, sunR), bbox: [sunX - sunR, sunY - sunR, sunR * 2, sunR * 2], tone: 0.3, role });

  const figure = (cx: number, baseY: number, h: number) => {
    const bw = h * 0.28;
    const headR = h * 0.1;
    push({ layer: "subject", d: `M${f(cx - bw)} ${f(baseY)}L${f(cx - bw * 0.55)} ${f(baseY - h * 0.62)}Q${f(cx)} ${f(baseY - h * 0.7)} ${f(cx + bw * 0.55)} ${f(baseY - h * 0.62)}L${f(cx + bw)} ${f(baseY)}Z`, bbox: [cx - bw, baseY - h * 0.7, bw * 2, h * 0.7], tone: 1, role: "ink" });
    push({ layer: "subject", d: circlePath(cx, baseY - h * 0.78, headR), bbox: [cx - headR, baseY - h * 0.78 - headR, headR * 2, headR * 2], tone: 1, role: "ink" });
  };

  if (motif === "horizon") {
    sun();
    const h1 = hill(rng, W, A * 0.74, A * 0.2, A);
    const h2 = hill(rng, W, A * 0.88, A * 0.16, A, 1.1);
    push({ layer: "far", d: h1.d, bbox: h1.bbox, tone: 0.45, role: "muted" });
    push({ layer: "near", d: h2.d, bbox: h2.bbox, tone: 0.85, role: "ink" });
    figure(W * (0.3 + rng() * 0.4), A * 0.78, A * 0.2);
  } else if (motif === "mountains") {
    sun("accent2");
    const peaks = (baseY: number, count: number, hMin: number, hMax: number) => {
      let d = `M0 ${f(A)}L0 ${f(baseY)}`;
      let minY = baseY;
      for (let i = 0; i < count; i++) {
        const x0 = (i / count) * W;
        const x1 = ((i + 1) / count) * W;
        const peakX = x0 + (x1 - x0) * (0.3 + rng() * 0.4);
        const peakY = baseY - (hMin + rng() * (hMax - hMin));
        minY = Math.min(minY, peakY);
        d += `L${f(peakX)} ${f(peakY)}L${f(x1)} ${f(baseY - rng() * 40)}`;
      }
      d += `L${f(W)} ${f(A)}Z`;
      return { d, bbox: [0, minY, W, A - minY] as [number, number, number, number] };
    };
    const far = peaks(A * 0.66, 3, A * 0.16, A * 0.3);
    const near = peaks(A * 0.86, 4, A * 0.1, A * 0.22);
    push({ layer: "far", d: far.d, bbox: far.bbox, tone: 0.4, role: "muted" });
    push({ layer: "near", d: near.d, bbox: near.bbox, tone: 0.9, role: "ink" });
    for (let i = 0; i < 3; i++) {
      const bx = W * (0.55 + rng() * 0.35);
      const by = A * (0.18 + rng() * 0.2);
      push({ layer: "detail", d: `M${f(bx)} ${f(by)}q${f(14)} ${f(-18)} ${f(28)} 0q${f(14)} ${f(-18)} ${f(28)} 0`, bbox: [bx, by - 18, 56, 20], tone: 1, role: "ink" });
    }
  } else if (motif === "city") {
    sun("accent2");
    let x = -W * 0.02;
    while (x < W) {
      const w = W * (0.07 + rng() * 0.1);
      const h = A * (0.2 + rng() * 0.5);
      const top = A * 0.92 - h;
      push({ layer: rng() > 0.45 ? "mid" : "near", d: rectPath(x, top, w, A * 0.92 - top), bbox: [x, top, w, h], tone: 0.55 + rng() * 0.4, role: rng() > 0.7 ? "muted" : "ink" });
      const cols = Math.max(1, Math.floor(w / 36));
      const rows = Math.max(1, Math.floor(h / 64));
      for (let c = 0; c < cols; c++)
        for (let r = 0; r < rows; r++) {
          if (rng() > 0.45) continue;
          const wx = x + 12 + c * ((w - 24) / cols);
          const wy = top + 20 + r * 64;
          push({ layer: "detail", d: rectPath(wx, wy, 14, 22), bbox: [wx, wy, 14, 22], tone: 0, role: "paper" });
        }
      x += w + W * 0.006;
    }
    push({ layer: "near", d: rectPath(0, A * 0.92, W, A * 0.08), bbox: [0, A * 0.92, W, A * 0.08], tone: 1, role: "ink" });
  } else if (motif === "waves") {
    sun();
    for (let i = 0; i < 4; i++) {
      const by = A * (0.58 + i * 0.1);
      const h = hill(rng, W, by, 36 + i * 10, A, 3 + i);
      push({ layer: i < 2 ? "far" : "near", d: h.d, bbox: h.bbox, tone: 0.35 + i * 0.18, role: i % 2 ? "ink" : "muted" });
    }
    const bx = W * (0.3 + rng() * 0.4);
    const by = A * 0.7;
    const bw = W * 0.22;
    push({ layer: "subject", d: `M${f(bx - bw / 2)} ${f(by)}L${f(bx + bw / 2)} ${f(by)}L${f(bx + bw * 0.35)} ${f(by + 36)}L${f(bx - bw * 0.35)} ${f(by + 36)}Z`, bbox: [bx - bw / 2, by, bw, 36], tone: 1, role: "ink" });
    push({ layer: "subject", d: `M${f(bx)} ${f(by)}L${f(bx)} ${f(by - bw * 0.7)}L${f(bx + bw * 0.38)} ${f(by - 10)}Z`, bbox: [bx, by - bw * 0.7, bw * 0.38, bw * 0.7], tone: 0.8, role: "paper" });
  } else if (motif === "arch") {
    sun("accent2");
    const aw = W * 0.5;
    const ax = (W - aw) / 2;
    const top = A * 0.2;
    const base = A * 0.86;
    push({ layer: "mid", d: `M${f(ax - 30)} ${f(base)}L${f(ax - 30)} ${f(top + aw / 2)}A${f(aw / 2 + 30)} ${f(aw / 2 + 30)} 0 0 1 ${f(ax + aw + 30)} ${f(top + aw / 2)}L${f(ax + aw + 30)} ${f(base)}Z`, bbox: [ax - 30, top - 30, aw + 60, base - top + 30], tone: 0.8, role: "ink" });
    push({ layer: "subject", d: `M${f(ax + 40)} ${f(base)}L${f(ax + 40)} ${f(top + aw / 2)}A${f(aw / 2 - 40)} ${f(aw / 2 - 40)} 0 0 1 ${f(ax + aw - 40)} ${f(top + aw / 2)}L${f(ax + aw - 40)} ${f(base)}Z`, bbox: [ax + 40, top + 40, aw - 80, base - top - 40], tone: 0.2, role: "paper" });
    figure(W / 2, base, A * 0.3);
    for (let i = 0; i < 5; i++) push({ layer: "near", d: rectPath(ax - 120 + i * 0, base + i * 14, aw + 240, 14), bbox: [ax - 120, base + i * 14, aw + 240, 14], tone: 0.9 - i * 0.1, role: "ink" });
  } else {
    sun("accent");
    const cx = W / 2;
    const headR = Math.min(W, A) * 0.2;
    const cy = A * 0.42;
    push({ layer: "subject", d: `M${f(cx - W * 0.42)} ${f(A)}Q${f(cx - W * 0.4)} ${f(cy + headR * 1.5)} ${f(cx)} ${f(cy + headR * 1.4)}Q${f(cx + W * 0.4)} ${f(cy + headR * 1.5)} ${f(cx + W * 0.42)} ${f(A)}Z`, bbox: [cx - W * 0.42, cy + headR * 1.4, W * 0.84, A - cy - headR * 1.4], tone: 0.9, role: "ink" });
    push({ layer: "subject", d: circlePath(cx, cy, headR), bbox: [cx - headR, cy - headR, headR * 2, headR * 2], tone: 0.55, role: "muted" });
    push({ layer: "subject", d: `M${f(cx - headR * 1.25)} ${f(cy - headR * 0.55)}L${f(cx + headR * 1.25)} ${f(cy - headR * 0.55)}L${f(cx + headR * 0.7)} ${f(cy - headR * 1.55)}L${f(cx - headR * 0.7)} ${f(cy - headR * 1.55)}Z`, bbox: [cx - headR * 1.25, cy - headR * 1.55, headR * 2.5, headR], tone: 1, role: "ink" });
  }
  return shapes;
}

function roughen(d: string, rng: () => number, amount: number) {
  return d.replace(/(-?\d+\.?\d*) (-?\d+\.?\d*)/g, (_m, x, y) => `${f(+x + (rng() - 0.5) * amount)} ${f(+y + (rng() - 0.5) * amount)}`);
}

function halftone(shape: Shape, id: string, color: string, spacing: number, angleDeg: number, rng: () => number, density = 1, W = 0, H = 0) {
  const [bx, by, bw, bh] = shape.bbox;
  const angle = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const diag = Math.hypot(bw, bh) / 2 + spacing;
  let out = "";
  let count = 0;
  for (let u = -diag; u <= diag; u += spacing) {
    for (let v = -diag; v <= diag; v += spacing) {
      const x = cx + u * cos - v * sin;
      const y = cy + u * sin + v * cos;
      if (x < bx - spacing || x > bx + bw + spacing || y < by - spacing || y > by + bh + spacing) continue;
      const t = Math.min(1, Math.max(0, (y - by) / (bh || 1)));
      const field = Math.min(1, Math.max(0.1, (shape.tone * 0.55 + t * 0.55) * density));
      const r = spacing * 0.62 * field * (0.9 + rng() * 0.2);
      if (r < 0.7) continue;
      out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`;
      if (++count > 7000) break;
    }
    if (count > 7000) break;
  }
  void W;
  void H;
  return `<clipPath id="${id}"><path d="${shape.d}"/></clipPath><g clip-path="url(#${id})" fill="${color}">${out}</g>`;
}

export interface DemoArtOptions {
  style: StyleId;
  seed: number;
  prompt: string;
  width: number;
  height: number;
  label?: string;
  /** Use this preset instead of looking the id up (unsaved styles in the editor). */
  preset?: StylePreset;
}

export function renderDemoArtSvg(opts: DemoArtOptions): string {
  const { width: W, height: H } = opts;
  const preset = opts.preset ?? getPreset(opts.style);
  const style = artKindOf(preset);
  const pal = preset.palette;
  const rng = rngFrom(opts.seed * 2654435761);
  const motif = pickMotif(opts.prompt, rng);
  const shapes = compose(motif, rng, W, H);
  const unit = W / 1080;
  let body = "";
  let defs = "";
  let n = 0;
  const nextId = (p: string) => `${p}${n++}`;

  if (style === "sketchy-halftone") {
    for (const s of shapes) {
      const jitter = roughen(s.d, rng, 6 * unit);
      const shifted = `translate(${f(7 * unit)} ${f(5 * unit)})`;
      if (s.layer === "sun") {
        body += `<path d="${jitter}" fill="${pal.accent}" transform="${shifted}" opacity=".92"/><path d="${jitter}" fill="none" stroke="${pal.ink}" stroke-width="${f(3.2 * unit)}" stroke-linejoin="round"/>`;
      } else if (s.layer === "far" || s.layer === "mid") {
        const id = nextId("ht");
        const out = halftone(s, id, pal.ink, 17 * unit, 45, rng, 0.9);
        defs += out.match(/<clipPath.*?<\/clipPath>/)?.[0] ?? "";
        body += out.replace(/<clipPath.*?<\/clipPath>/, "") + `<path d="${jitter}" fill="none" stroke="${pal.ink}" stroke-width="${f(2.6 * unit)}"/>`;
      } else if (s.role === "paper") {
        body += `<path d="${s.d}" fill="${pal.paper}"/>`;
      } else if (s.layer === "detail") {
        body += `<path d="${s.d}" fill="none" stroke="${pal.ink}" stroke-width="${f(3 * unit)}" stroke-linecap="round"/>`;
      } else {
        body += `<path d="${jitter}" fill="${s.role === "muted" ? pal.muted : pal.ink}" stroke="${pal.ink}" stroke-width="${f(3 * unit)}" stroke-linejoin="round"/>`;
      }
    }
    for (let i = 0; i < 70; i++) body += `<circle cx="${f(rng() * W)}" cy="${f(rng() * H * 0.8)}" r="${f((0.8 + rng() * 2.4) * unit)}" fill="${pal.ink}" opacity="${f(0.25 + rng() * 0.4)}"/>`;
  } else if (style === "risograph-editorial") {
    const drift = preset.texture.registrationDriftPx * unit;
    let pink = "";
    let blue = "";
    for (const s of shapes) {
      if (s.role === "paper") {
        blue += `<path d="${s.d}" fill="${pal.paper}"/>`;
        continue;
      }
      const toPink = s.role === "accent" || s.role === "accent2" || s.layer === "far";
      if (toPink) pink += `<path d="${s.d}" fill="${s.role === "accent2" ? pal.accent2 : pal.accent}"/>`;
      else if (s.layer === "mid" || s.layer === "near") {
        const id = nextId("rs");
        const out = halftone(s, id, pal.ink, 14 * unit, 15, rng, 1.25);
        defs += out.match(/<clipPath.*?<\/clipPath>/)?.[0] ?? "";
        blue += out.replace(/<clipPath.*?<\/clipPath>/, "") + `<path d="${s.d}" fill="${pal.ink}" opacity=".78"/>`;
      } else blue += `<path d="${s.d}" fill="${pal.ink}"/>`;
    }
    body += `<g style="mix-blend-mode:multiply">${pink}</g><g style="mix-blend-mode:multiply" transform="translate(${f(drift)} ${f(-drift * 0.7)})">${blue}</g>`;
    for (let i = 0; i < 9; i++) body += `<rect x="${f(rng() * W)}" y="${f(H * 0.05 + rng() * H * 0.6)}" width="${f(W * 0.05 + rng() * W * 0.1)}" height="${f(5 * unit)}" fill="${pal.accent2}" opacity=".7" style="mix-blend-mode:multiply"/>`;
  } else if (style === "vintage-engraving") {
    const sp = (tone: number) => f((16 - tone * 10) * unit);
    for (const t of [0.2, 0.5, 0.8, 1]) {
      const s1 = sp(t);
      defs += `<pattern id="h${Math.round(t * 10)}" patternUnits="userSpaceOnUse" width="${s1}" height="${s1}" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="${s1}" stroke="${pal.ink}" stroke-width="${f((1 + t * 1.8) * unit)}"/></pattern>`;
      defs += `<pattern id="x${Math.round(t * 10)}" patternUnits="userSpaceOnUse" width="${s1}" height="${s1}" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="${s1}" stroke="${pal.ink}" stroke-width="${f((0.8 + t) * unit)}"/></pattern>`;
    }
    for (let y = 0; y < H * 0.5; y += 11 * unit) body += `<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}" stroke="${pal.ink}" stroke-width="${f(1.1 * unit)}" opacity="${f(0.1 + (y / (H * 0.5)) * 0.12)}"/>`;
    for (const s of shapes) {
      const t = s.tone > 0.8 ? 1 : s.tone > 0.5 ? 0.8 : s.tone > 0.3 ? 0.5 : 0.2;
      const key = Math.round(t * 10);
      if (s.layer === "sun") {
        const [bx, by, bw] = s.bbox;
        const r = bw / 2;
        for (let a = 0; a < 360; a += 6) {
          const rad = (a * Math.PI) / 180;
          body += `<line x1="${f(bx + r + Math.cos(rad) * r * 1.15)}" y1="${f(by + r + Math.sin(rad) * r * 1.15)}" x2="${f(bx + r + Math.cos(rad) * r * (1.5 + (a % 12 ? 0 : 0.25)))}" y2="${f(by + r + Math.sin(rad) * r * (1.5 + (a % 12 ? 0 : 0.25)))}" stroke="${pal.ink}" stroke-width="${f(1.2 * unit)}" opacity=".55"/>`;
        }
        body += `<path d="${s.d}" fill="${pal.paper}" stroke="${pal.ink}" stroke-width="${f(2 * unit)}"/><path d="${s.d}" fill="url(#h2)" opacity=".7"/>`;
      } else if (s.role === "paper") body += `<path d="${s.d}" fill="${pal.paper}"/>`;
      else if (s.layer === "detail") body += `<path d="${s.d}" fill="none" stroke="${pal.ink}" stroke-width="${f(2.4 * unit)}" stroke-linecap="round"/>`;
      else body += `<path d="${s.d}" fill="${pal.paper}"/><path d="${s.d}" fill="url(#h${key})"/><path d="${s.d}" fill="url(#x${key})" opacity="${t > 0.7 ? 0.9 : 0.5}"/><path d="${s.d}" fill="none" stroke="${pal.ink}" stroke-width="${f(2.2 * unit)}" stroke-linejoin="round"/>`;
    }
    const m = 34 * unit;
    body += `<rect x="${f(m)}" y="${f(m)}" width="${f(W - 2 * m)}" height="${f(H - 2 * m)}" fill="none" stroke="${pal.ink}" stroke-width="${f(2.4 * unit)}"/><rect x="${f(m + 12 * unit)}" y="${f(m + 12 * unit)}" width="${f(W - 2 * m - 24 * unit)}" height="${f(H - 2 * m - 24 * unit)}" fill="none" stroke="${pal.ink}" stroke-width="${f(0.9 * unit)}"/>`;
  } else {
    for (const s of shapes) {
      const fill =
        s.layer === "sun"
          ? s.role === "accent2"
            ? pal.accent2
            : pal.accent
          : s.role === "paper"
            ? pal.paper
            : s.layer === "far"
              ? pal.accent2
              : s.role === "muted"
                ? pal.muted
                : s.layer === "mid"
                  ? pal.accent2
                  : pal.ink;
      body += `<path d="${s.d}" fill="${fill}"${s.layer === "detail" && s.role !== "paper" ? ` stroke="${pal.ink}" stroke-width="${f(3 * unit)}" fill="none" stroke-linecap="round"` : ""}/>`;
    }
    body += `<circle cx="${f(W * 0.12)}" cy="${f(H * 0.07)}" r="${f(10 * unit)}" fill="${pal.accent}"/>`;
  }

  const paperTex = preset.texture.paper;
  const label = (opts.label ?? "DEMO ART").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>${defs}
<filter id="paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="3" seed="${(opts.seed % 541) + 3}"/><feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.18  0 0 0 ${f(paperTex * 0.28)} 0"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="${pal.paper}"/>
<rect width="${W}" height="${H}" filter="url(#paper)"/>
${body}
<text x="${f(56 * unit)}" y="${f(H - 48 * unit)}" font-family="Menlo, Courier, monospace" font-size="${f(20 * unit)}" letter-spacing="${f(3 * unit)}" fill="${pal.ink}" opacity=".38">${label}</text>
</svg>`;
}
