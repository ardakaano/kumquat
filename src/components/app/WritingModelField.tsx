"use client";

import { Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Field, NativeSelect } from "@/components/common/ui";
import { ProviderLogo } from "@/components/common/ProviderLogo";
import { cn } from "@/lib/utils";
import {
  OPENROUTER_MODEL_PRESETS,
  formatPerMTok,
  openRouterModelPreset,
  openRouterVendor,
  type OpenRouterModelPreset,
} from "@/shared/llm-models";
import type { AppSettings } from "@/shared/types";

type VendorCard = "anthropic" | "deepseek" | "minimax";

const CARDS: { id: VendorCard; label: string; sub: string; logo: string; viaOpenRouter: boolean }[] = [
  { id: "anthropic", label: "Anthropic", sub: "Claude models, direct", logo: "anthropic", viaOpenRouter: false },
  { id: "deepseek", label: "DeepSeek", sub: "via OpenRouter", logo: "deepseek", viaOpenRouter: true },
  { id: "minimax", label: "MiniMax", sub: "via OpenRouter", logo: "minimax", viaOpenRouter: true },
];

function presetPrices(p: OpenRouterModelPreset) {
  return { openRouterInputPerMTokUsd: p.inputPerMTokUsd, openRouterOutputPerMTokUsd: p.outputPerMTokUsd };
}

/** Writing provider + model picker: Anthropic Claude directly, or DeepSeek/MiniMax/any model through OpenRouter. */
export function WritingModelField({ draft, setDraft }: { draft: AppSettings; setDraft: (s: AppSettings) => void }) {
  const isOpenRouter = draft.models.scriptProvider === "openrouter";
  const vendor = isOpenRouter ? openRouterVendor(draft.models.openRouterModel) : "anthropic";
  const preset = isOpenRouter ? openRouterModelPreset(draft.models.openRouterModel) : undefined;
  const selectedCard: VendorCard | null = !isOpenRouter ? "anthropic" : vendor === "deepseek" || vendor === "minimax" ? vendor : null;

  function chooseVendor(id: VendorCard) {
    if (id === "anthropic") {
      setDraft({ ...draft, models: { ...draft.models, scriptProvider: "anthropic" } });
      return;
    }
    const current = isOpenRouter && openRouterVendor(draft.models.openRouterModel) === id ? openRouterModelPreset(draft.models.openRouterModel) : undefined;
    const next = current ?? OPENROUTER_MODEL_PRESETS.find((m) => m.vendor === id)!;
    setDraft({
      ...draft,
      models: { ...draft.models, scriptProvider: "openrouter", openRouterModel: next.id },
      prices: { ...draft.prices, ...presetPrices(next) },
    });
  }

  function chooseOpenRouterModel(id: string) {
    const next = openRouterModelPreset(id.trim());
    setDraft({
      ...draft,
      models: { ...draft.models, scriptProvider: "openrouter", openRouterModel: id },
      ...(next ? { prices: { ...draft.prices, ...presetPrices(next) } } : {}),
    });
  }

  return (
    <div className="space-y-4 sm:col-span-2">
      <div role="radiogroup" aria-label="Writing provider" className="grid gap-3 sm:grid-cols-3">
        {CARDS.map((card) => {
          const on = selectedCard === card.id;
          return (
            <button
              key={card.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => chooseVendor(card.id)}
              className={cn(
                "flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors",
                on ? "border-primary bg-primary/10" : "border-border bg-background hover:border-primary/50",
              )}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background">
                <ProviderLogo name={card.logo} className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                  {card.label}
                  {on ? <Check className="size-3.5 text-success" /> : null}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                  {card.viaOpenRouter ? <ProviderLogo name="openrouter" className="size-3" /> : null}
                  {card.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {!isOpenRouter ? (
        <Field label="Anthropic model ID" htmlFor="m-script" hint="Any Claude model your Anthropic account can use (for example claude-sonnet-5-5). Anthropic retires model IDs over time; edit it here.">
          <Input
            id="m-script"
            value={draft.models.script}
            onChange={(e) => setDraft({ ...draft, models: { ...draft.models, script: e.target.value } })}
            className="h-9 font-mono text-[12.5px] sm:max-w-md"
          />
        </Field>
      ) : (
        <div className="space-y-3 rounded-2xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12.5px] font-medium">
              <ProviderLogo name="openrouter" />
              OpenRouter model
              {vendor === "deepseek" || vendor === "minimax" ? <ProviderLogo name={vendor} className="ml-1 size-3.5" /> : null}
            </div>
            <span className="text-[11.5px] tabular-nums text-muted-foreground">
              {formatPerMTok(draft.prices.openRouterInputPerMTokUsd)} in / {formatPerMTok(draft.prices.openRouterOutputPerMTokUsd)} out per 1M tokens
            </span>
          </div>

          {vendor === "deepseek" || vendor === "minimax" ? (
            <Field label={`${vendor === "deepseek" ? "DeepSeek" : "MiniMax"} presets`} htmlFor="m-openrouter-preset">
              <NativeSelect
                id="m-openrouter-preset"
                value={preset ? preset.id : ""}
                onChange={(e) => chooseOpenRouterModel(e.target.value)}
                aria-label={`${vendor === "deepseek" ? "DeepSeek" : "MiniMax"} model preset`}
              >
                {!preset ? <option value="">Custom model ID below</option> : null}
                {OPENROUTER_MODEL_PRESETS.filter((m) => m.vendor === vendor).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} · {formatPerMTok(m.inputPerMTokUsd)} in / {formatPerMTok(m.outputPerMTokUsd)} out · {Math.round(m.contextK)}K context
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}

          <Field
            label="OpenRouter model ID"
            htmlFor="m-openrouter-model"
            hint="Any model slug from openrouter.ai/models. Picking a preset fills in its price; for a custom model, update the OpenRouter unit prices below."
          >
            <Input
              id="m-openrouter-model"
              value={draft.models.openRouterModel}
              onChange={(e) => chooseOpenRouterModel(e.target.value)}
              placeholder="deepseek/deepseek-v4.1-flash-1214"
              spellCheck={false}
              className="h-9 font-mono text-[12.5px]"
            />
          </Field>

          <p className="text-[12px] leading-relaxed text-muted-foreground">
            {preset ? preset.note : "Custom OpenRouter model: check its input/output prices on openrouter.ai/models and enter them under Unit prices."}{" "}
            OpenRouter bills your account directly; web research on Topic to Video adds a small OpenRouter search fee.
          </p>
        </div>
      )}
    </div>
  );
}
