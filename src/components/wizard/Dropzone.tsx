"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";

export function Dropzone({ accept, onFile, busy, title, hint, icon }: { accept: string; onFile: (file: File) => void; busy?: boolean; title: string; hint: string; icon?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !busy) onFile(f);
      }}
      className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center transition-colors", over ? "border-primary bg-primary/10" : "border-border bg-background hover:border-primary/50")}
    >
      <div className="text-muted-foreground">{busy ? <Loader2 className="size-7 animate-spin" /> : icon ?? <Upload className="size-7" strokeWidth={1.5} />}</div>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="text-[14px] font-medium text-foreground underline-offset-4 hover:underline disabled:opacity-60">
        {busy ? "Working…" : title}
      </button>
      <p className="max-w-sm text-[12px] leading-relaxed text-muted-foreground">{hint}</p>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}
