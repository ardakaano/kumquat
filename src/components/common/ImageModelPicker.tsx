"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApi } from "@/components/common/api";
import { Note, Spinner } from "@/components/common/ui";
import { cn } from "@/lib/utils";
import { formatUsd } from "@/shared/format";

export interface ImageModelRow {
  id: string;
  label: string;
  tier: "cheap" | "balanced" | "premium";
  unit: string;
  note: string;
  featured?: boolean;
  perImageUsd: number;
  live: boolean;
}

const TIER: Record<ImageModelRow["tier"], string> = { cheap: "Cheapest", balanced: "Balanced", premium: "Premium" };
const money = (n: number) => (n < 0.1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

/** The illustration model is never assumed: the default from Settings is only a suggestion until it is clicked. */
export function ImageModelPicker({
  value,
  confirmed,
  suggestedId,
  scenes,
  fallbackUsd,
  onChoose,
}: {
  value: string;
  confirmed: boolean;
  suggestedId: string;
  scenes: number;
  fallbackUsd: number;
  onChoose: (id: string) => void;
}) {
  const { data, loading } = useApi<{ models: ImageModelRow[] }>("/api/image-models");
  const [all, setAll] = useState(false);
  const [custom, setCustom] = useState("");
  const models = data?.models ?? [];
  const isCustom = confirmed && value !== "" && !models.some((m) => m.id === value);
  const shown = all || (confirmed && models.some((m) => m.id === value && !m.featured)) ? models : models.filter((m) => m.featured);

  return (
    <div className="space-y-4">
      {loading && !data ? <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Spinner /> Loading models and prices…</div> : null}
      <div role="radiogroup" aria-label="Illustration model" className="grid gap-3 md:grid-cols-2">
        {shown.map((m) => {
          const on = confirmed && value === m.id;
          const suggested = !confirmed && suggestedId === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChoose(m.id)}
              className={cn("flex flex-col rounded-2xl border p-4 text-left transition-colors", on ? "border-primary bg-primary/10" : suggested ? "border-dashed border-primary/60 bg-background" : "border-border bg-background hover:border-primary/50")}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-[14.5px] font-semibold">{m.label}</span>
                {on ? <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-success"><Check className="size-3.5" /> Chosen</span> : suggested ? <span className="shrink-0 text-[11px] text-lilac">Your Settings default · click to choose</span> : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-[15px] font-semibold tabular-nums">≈ {money(m.perImageUsd)}<span className="ml-1 text-[11.5px] font-normal text-muted-foreground">per image{m.unit === "usage" ? " (assumed)" : ""}</span></span>
                <span className="text-[12px] text-muted-foreground tabular-nums">≈ {formatUsd(m.perImageUsd * scenes)} for ~{scenes} images</span>
              </div>
              <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{m.note}</p>
              <span className="mt-2 inline-block w-fit rounded border border-border px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">{TIER[m.tier]}</span>
            </button>
          );
        })}
      </div>

      {models.length > 0 && !all ? <Button type="button" variant="ghost" size="sm" onClick={() => setAll(true)}>Show all {models.length} models</Button> : null}

      <details className="rounded-xl border border-border bg-background p-3 text-[12.5px]" open={isCustom || undefined}>
        <summary className="cursor-pointer text-muted-foreground">Use another fal model ID</summary>
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <Input aria-label="Custom fal model ID" value={isCustom ? value : custom} onChange={(e) => setCustom(e.target.value)} placeholder="fal-ai/…" className="h-9 font-mono text-[12.5px]" />
            <Button type="button" variant="secondary" disabled={custom.trim().length < 3} onClick={() => onChoose(custom.trim())}>Use this model</Button>
          </div>
          <p className="text-muted-foreground">Its price is unknown here, so the estimate uses your Settings price of {money(fallbackUsd)} per image. Frameflow reads the model&apos;s public input fields and sends only the ones it declares.</p>
          {isCustom ? <p className="inline-flex items-center gap-1.5 text-success"><Check className="size-3.5" /> Chosen: <span className="font-mono">{value}</span></p> : null}
        </div>
      </details>

      {!confirmed ? <p className="text-[12px] text-warning">Choose a model to continue. Nothing is assumed.</p> : null}
      {confirmed && models.length > 0 ? <Note>Every illustration is billed by the model you choose. You still see the full estimate and set a maximum spend before anything is generated.</Note> : null}
    </div>
  );
}
