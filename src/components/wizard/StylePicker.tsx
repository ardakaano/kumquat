"use client";

import { Check } from "lucide-react";
import { ArtPreview } from "@/components/common/ArtPreview";
import { cn } from "@/lib/utils";
import { STYLE_PRESETS } from "@/shared/styles";
import { STYLE_IDS, type StyleId } from "@/shared/types";

export function StylePicker({ value, onChange, label = "Visual style" }: { value: StyleId; onChange: (s: StyleId) => void; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {STYLE_IDS.map((id) => {
        const s = STYLE_PRESETS[id];
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(id)}
            className={cn("group relative overflow-hidden rounded-2xl border bg-background text-left transition-colors", on ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50")}
          >
            <ArtPreview style={id} seed={12} prompt="a printer in a workshop with a heavy wooden press" width={180} height={240} className="aspect-[3/4] w-full object-cover" />
            <div className="p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold">{s.name}</span>
                {on ? <Check className="size-4 text-primary" /> : null}
              </div>
              <div className="mt-2 flex gap-1" aria-hidden>
                {[s.palette.paper, s.palette.ink, s.palette.accent, s.palette.accent2].map((c) => (
                  <span key={c} className="size-3.5 rounded-full border border-border" style={{ background: c }} />
                ))}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
