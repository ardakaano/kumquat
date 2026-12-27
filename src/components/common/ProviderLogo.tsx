/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

const LOGOS: Record<string, { src: string; alt: string; wide?: boolean }> = {
  anthropic: { src: "/logos/anthropic.svg", alt: "Anthropic" },
  openrouter: { src: "/logos/openrouter.svg", alt: "OpenRouter" },
  deepseek: { src: "/logos/deepseek.svg", alt: "DeepSeek" },
  minimax: { src: "/logos/minimax.svg", alt: "MiniMax" },
  elevenlabs: { src: "/logos/elevenlabs.svg", alt: "ElevenLabs" },
  treg: { src: "/logos/treg.svg", alt: "treg" },
  fal: { src: "/logos/fal.svg", alt: "fal", wide: true },
};

/** Local provider mark. Bundled as SVG so the UI works offline and never leaks requests to a logo CDN. */
export function ProviderLogo({ name, className }: { name: keyof typeof LOGOS | string; className?: string }) {
  const logo = LOGOS[name];
  if (!logo) return null;
  return <img src={logo.src} alt={logo.alt} className={cn(logo.wide ? "h-4 w-auto max-w-[34px]" : "size-4", "shrink-0 object-contain", className)} loading="lazy" decoding="async" />;
}
