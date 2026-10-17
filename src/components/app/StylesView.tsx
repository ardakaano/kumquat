"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ArtPreview } from "@/components/common/ArtPreview";
import { PageHeader } from "@/components/common/ui";
import { STYLE_PRESETS } from "@/shared/styles";
import { STYLE_IDS } from "@/shared/types";

const PROMPTS = ["a printer in a workshop with a heavy wooden press and stacks of books", "ships in a harbor at dawn", "a city skyline"];

export function StylesView() {
  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader
        eyebrow="Library"
        title="Style Library"
        description="Four art directions. Each one defines palette, prompt scaffolding, texture, caption treatment, transitions and motion. Every project keeps its own style bible built from one of these."
      />
      <div className="mt-8 space-y-6">
        {STYLE_IDS.map((id) => {
          const s = STYLE_PRESETS[id];
          return (
            <section key={id} className="panel grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:p-6" aria-labelledby={`style-${id}`}>
              <div className="flex flex-col">
                <h2 id={`style-${id}`} className="display text-[30px] leading-tight">{s.name}</h2>
                <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{s.tagline}</p>
                <div className="mt-5 flex gap-2" aria-label="Palette">
                  {Object.entries(s.palette).map(([k, v]) => (
                    <div key={k} className="text-center">
                      <div className="size-9 rounded-lg border border-border" style={{ background: v }} title={`${k} ${v}`} />
                      <div className="mt-1 font-mono text-[9px] uppercase text-muted-foreground">{k}</div>
                    </div>
                  ))}
                </div>
                <dl className="mt-5 grid grid-cols-[110px_1fr] gap-y-2 text-[12.5px]">
                  <dt className="text-muted-foreground">Captions</dt>
                  <dd>{s.caption.style} · {s.caption.font} · {s.caption.weight}{s.caption.uppercase ? " · caps" : ""}</dd>
                  <dt className="text-muted-foreground">Transition</dt>
                  <dd>{s.transition.kind} · {s.transition.frames} frames</dd>
                  <dt className="text-muted-foreground">Motion</dt>
                  <dd>{s.motionDefaults.join(", ")}</dd>
                  <dt className="text-muted-foreground">Texture</dt>
                  <dd>grain {Math.round(s.texture.grain * 100)}% · paper {Math.round(s.texture.paper * 100)}%{s.texture.registrationDriftPx ? ` · drift ${s.texture.registrationDriftPx}px` : ""}</dd>
                </dl>
                <details className="mt-4 text-[12px] text-muted-foreground">
                  <summary className="cursor-pointer text-foreground/80">Prompt scaffold</summary>
                  <p className="mt-2 leading-relaxed">{s.promptScaffold}.</p>
                  <p className="mt-2 leading-relaxed"><span className="text-foreground/70">Avoid:</span> {s.negativePrompt}.</p>
                </details>
                <div className="mt-auto pt-5">
                  <Link href={`/new?style=${id}`} className={buttonVariants({ variant: "outline" })}>
                    Use in a new video <ArrowRight data-icon="inline-end" />
                  </Link>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {PROMPTS.map((p, i) => (
                  <ArtPreview key={p} style={id} seed={10 + i} prompt={p} className="aspect-[9/16] w-full rounded-xl border border-border object-cover" />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-6 text-[12px] text-muted-foreground">Previews are generated locally as placeholder art. Real projects render this direction through your image provider using the scaffold above.</p>
    </div>
  );
}
