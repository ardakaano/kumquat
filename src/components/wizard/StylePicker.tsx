"use client";

import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { ArtPreview } from "@/components/common/ArtPreview";
import { useStyles } from "@/components/common/styles";
import { cn } from "@/lib/utils";
import type { StyleId } from "@/shared/types";

export function StylePicker({ value, onChange, label = "Visual style" }: { value: StyleId; onChange: (s: StyleId) => void; label?: string }) {
  const { styles } = useStyles();
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {styles.map((s) => {
        const on = value === s.id;
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(s.id)}
            className={cn("group relative overflow-hidden rounded-2xl border bg-background text-left transition-colors", on ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50")}
          >
            <ArtPreview style={s.id} preset={s} seed={12} prompt="a printer in a workshop with a heavy wooden press" width={180} height={240} className="aspect-[3/4] w-full object-cover" />
            <div className="p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[13px] font-semibold">{s.name}</span>
                {on ? <Check className="size-4 shrink-0 text-primary" /> : s.custom ? <span className="shrink-0 rounded border border-border px-1 font-mono text-[9px] uppercase text-muted-foreground">yours</span> : null}
              </div>
              <div className="mt-2 flex gap-1" aria-hidden>
                {[s.palette.paper, s.palette.ink, s.palette.accent, s.palette.accent2].map((c, i) => (
                  <span key={`${c}-${i}`} className="size-3.5 rounded-full border border-border" style={{ background: c }} />
                ))}
              </div>
            </div>
          </button>
        );
      })}
      <Link href="/styles/new" target="_blank" className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-4 text-center text-[12.5px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground">
        <Plus className="size-5" />
        New style
        <span className="text-[11px]">Opens in a new tab. It appears here when you come back.</span>
      </Link>
    </div>
  );
}
