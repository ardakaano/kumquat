"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/common/ui";
import { TEMPLATES } from "@/shared/templates";
import { STYLE_PRESETS } from "@/shared/styles";
import { LANGUAGE_LABEL } from "@/shared/format";

export function TemplatesView() {
  return (
    <div className="mx-auto w-full max-w-[1400px] px-6 py-8 lg:px-10 lg:py-10">
      <PageHeader eyebrow="Library" title="Templates" description="A handful of starting points. A template only pre-fills the wizard (style, length, format, captions); nothing is generated until you approve it." />
      <ul className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((t) => {
          const p = STYLE_PRESETS[t.style];
          return (
            <li key={t.id} className="panel flex flex-col p-5">
              <div className="flex gap-1.5" aria-hidden>
                {[p.palette.paper, p.palette.ink, p.palette.accent, p.palette.accent2].map((c) => (
                  <span key={c} className="size-5 rounded-full border border-border" style={{ background: c }} />
                ))}
              </div>
              <h2 className="display mt-4 text-[26px] leading-tight">{t.name}</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{t.description}</p>
              <div className="mt-4 flex flex-wrap gap-1.5 text-[11px]">
                {[LANGUAGE_LABEL[t.language], `${t.targetSeconds}s`, t.format, p.name, `captions: ${t.captionStyle}`].map((c) => (
                  <span key={c} className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-muted-foreground">{c}</span>
                ))}
              </div>
              <div className="mt-auto pt-5">
                <Link href={`/new?template=${t.id}`} className={buttonVariants({ variant: "outline" })}>
                  Use template <ArrowRight data-icon="inline-end" />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
