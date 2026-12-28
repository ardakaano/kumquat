"use client";

import { useState } from "react";
import { Check, CheckCircle2, CircleAlert, Cpu, Loader2, Plus, Plug, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/common/api";
import { Field, NativeSelect } from "@/components/common/ui";
import { ProviderLogo } from "@/components/common/ProviderLogo";
import { cn } from "@/lib/utils";
import {
  DEFAULT_LOCAL_BASE_URL,
  LOCAL_KEY_ENV,
  OPENROUTER_MODEL_PRESETS,
  activeCustomProvider,
  customProviderKeyName,
  formatPerMTok,
  isHttpUrl,
  openRouterModelPreset,
  openRouterVendor,
  slugifyProviderId,
  type CustomProvider,
  type OpenRouterModelPreset,
} from "@/shared/llm-models";
import type { AppSettings } from "@/shared/types";

type ProviderCard = "anthropic" | "deepseek" | "minimax" | "local" | "custom";

const CARDS: { id: ProviderCard; label: string; sub: string; logo?: string; icon?: typeof Cpu; viaOpenRouter?: boolean }[] = [
  { id: "anthropic", label: "Anthropic", sub: "Claude models, direct", logo: "anthropic" },
  { id: "deepseek", label: "DeepSeek", sub: "via OpenRouter", logo: "deepseek", viaOpenRouter: true },
  { id: "minimax", label: "MiniMax", sub: "via OpenRouter", logo: "minimax", viaOpenRouter: true },
  { id: "local", label: "Local model", sub: "Ollama, LM Studio, llama.cpp", icon: Cpu },
  { id: "custom", label: "Other providers", sub: "Any OpenAI-compatible API", icon: Plug },
];

export interface ProviderKeyStatus {
  local: boolean;
  custom: Record<string, boolean>;
}

interface DiscoverResult {
  ok: boolean;
  models: string[];
  baseUrl?: string;
  detail: string;
}

function presetPrices(p: OpenRouterModelPreset) {
  return { openRouterInputPerMTokUsd: p.inputPerMTokUsd, openRouterOutputPerMTokUsd: p.outputPerMTokUsd };
}

function parsePrice(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function uniqueProviderId(name: string, existing: CustomProvider[]): string {
  const base = slugifyProviderId(name);
  if (!existing.some((p) => p.id === base)) return base;
  for (let i = 2; i < 100; i++) {
    const candidate = `${base}-${i}`;
    if (!existing.some((p) => p.id === candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

/** "Discover models" button + result + picker, shared by the local and custom provider panels. */
function ModelDiscovery({
  baseUrl,
  model,
  result,
  busy,
  onDiscover,
  onModel,
}: {
  baseUrl: string;
  model: string;
  result?: DiscoverResult;
  busy: boolean;
  onDiscover: () => void;
  onModel: (m: string) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDiscover} disabled={busy || !baseUrl.trim()}>
          {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          {busy ? "Checking…" : "Discover models"}
        </Button>
        {result?.ok && result.models.length > 0 ? (
          <NativeSelect
            aria-label="Discovered models"
            value={result.models.includes(model) ? model : ""}
            onChange={(e) => {
              if (e.target.value) onModel(e.target.value);
            }}
            className="h-8 w-auto min-w-[220px] max-w-full py-0 text-[12px]"
          >
            <option value="">
              {result.models.length} model{result.models.length === 1 ? "" : "s"} found — pick one
            </option>
            {result.models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </NativeSelect>
        ) : null}
      </div>
      {result ? (
        <p role="status" className={cn("text-[11.5px] leading-snug", result.ok ? "text-success" : "text-warning")}>
          {result.detail}
          {result.ok && result.models.length > 0 && model && !result.models.includes(model) ? ` Your current model ID “${model}” is not in the list.` : ""}
        </p>
      ) : null}
    </div>
  );
}

/** Write-only API key input for local/custom writing providers (saved to .env immediately). */
function ProviderKeyInput({ envName, label, optional, saved, hint, placeholder, onChanged }: { envName: string; label: string; optional?: boolean; saved: boolean; hint?: React.ReactNode; placeholder?: string; onChanged?: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (next: string | null) => {
    setBusy(true);
    try {
      await api("/api/settings/keys", { method: "PUT", json: { [envName]: next } });
      toast.success(next === null ? `${label} removed` : `${label} saved. It is active now, no restart needed.`);
      setValue("");
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the key");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-border bg-panel px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12.5px] font-medium">
            {label} {optional ? <span className="font-normal text-muted-foreground">(optional)</span> : null}
          </div>
          <div className="break-all font-mono text-[11px] text-muted-foreground">{envName}</div>
        </div>
        {saved ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-success"><CheckCircle2 className="size-4" /> Saved</span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground"><CircleAlert className="size-4" /> Not set</span>
        )}
      </div>
      <form
        className="mt-2.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) void save(value);
        }}
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder ?? (saved ? "Paste a new key to replace it" : "Paste the key here")}
          aria-label={`${envName} value`}
          className="h-8 font-mono text-[12px]"
        />
        <Button type="submit" size="sm" disabled={busy || !value.trim()}>Save</Button>
        {saved ? (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm(`Remove ${envName}?`) && void save(null)}>Remove</Button>
        ) : null}
      </form>
      {hint ? <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Writing provider + model picker: Anthropic Claude, DeepSeek/MiniMax via OpenRouter, a local model, or any other OpenAI-compatible provider. */
export function WritingModelField({ draft, setDraft, keyStatus, onKeysChanged }: { draft: AppSettings; setDraft: (s: AppSettings) => void; keyStatus?: ProviderKeyStatus; onKeysChanged?: () => void }) {
  const [discovering, setDiscovering] = useState<string | null>(null);
  const [discover, setDiscover] = useState<Record<string, DiscoverResult | undefined>>({});
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newBase, setNewBase] = useState("");
  const [newModel, setNewModel] = useState("");
  const [newIn, setNewIn] = useState("");
  const [newOut, setNewOut] = useState("");

  const provider = draft.models.scriptProvider;
  const isOpenRouter = provider === "openrouter";
  const vendor = isOpenRouter ? openRouterVendor(draft.models.openRouterModel) : "anthropic";
  const preset = isOpenRouter ? openRouterModelPreset(draft.models.openRouterModel) : undefined;
  const selectedCard: ProviderCard | null =
    provider === "anthropic" ? "anthropic" : provider === "local" ? "local" : provider === "custom" ? "custom" : vendor === "deepseek" || vendor === "minimax" ? vendor : null;

  const customList = draft.models.customProviders;
  const activeCustom = activeCustomProvider(draft);
  const local = draft.models.localModel;
  const localKey = "local";
  const customKey = activeCustom ? `custom:${activeCustom.id}` : "";

  function setModels(patch: Partial<AppSettings["models"]>) {
    setDraft({ ...draft, models: { ...draft.models, ...patch } });
  }

  function setLocal(patch: Partial<AppSettings["models"]["localModel"]>) {
    setModels({ localModel: { ...draft.models.localModel, ...patch } });
  }

  function updateCustom(id: string, patch: Partial<CustomProvider>) {
    setModels({ customProviders: customList.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  }

  function chooseVendor(id: ProviderCard) {
    if (id === "anthropic") {
      setModels({ scriptProvider: "anthropic" });
      return;
    }
    if (id === "local") {
      setModels({ scriptProvider: "local" });
      return;
    }
    if (id === "custom") {
      if (customList.length) setModels({ scriptProvider: "custom", customProviderId: draft.models.customProviderId || customList[0].id });
      else {
        setModels({ scriptProvider: "custom" });
        setAdding(true);
      }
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

  async function discoverModels(key: string, baseUrl: string, envName: string | undefined, applyBaseUrl: (u: string) => void) {
    setDiscovering(key);
    try {
      const res = await api<DiscoverResult>("/api/settings/writing/models", { method: "POST", json: { baseUrl, envName } });
      setDiscover((d) => ({ ...d, [key]: res }));
      if (res.ok && res.baseUrl && res.baseUrl !== baseUrl.trim().replace(/\/+$/, "")) applyBaseUrl(res.baseUrl);
    } catch (e) {
      setDiscover((d) => ({ ...d, [key]: { ok: false, models: [], detail: e instanceof Error ? e.message : "Could not reach the server." } }));
    } finally {
      setDiscovering(null);
    }
  }

  function removeCustom(id: string) {
    const p = customList.find((x) => x.id === id);
    if (!p || !window.confirm(`Remove ${p.name || "this provider"}? Its key in .env is left untouched.`)) return;
    const remaining = customList.filter((x) => x.id !== id);
    setModels({ customProviders: remaining, customProviderId: remaining.some((x) => x.id === draft.models.customProviderId) ? draft.models.customProviderId : remaining[0]?.id ?? "" });
  }

  function addCustom() {
    const name = newName.trim();
    if (!name) {
      setAddError("Give the provider a name.");
      return;
    }
    if (!isHttpUrl(newBase)) {
      setAddError("Enter a full http:// or https:// base URL (usually ending in /v1).");
      return;
    }
    const id = uniqueProviderId(name, customList);
    const added: CustomProvider = {
      id,
      name: name.slice(0, 40),
      baseUrl: newBase.trim().replace(/\/+$/, ""),
      model: newModel.trim(),
      inputPerMTokUsd: parsePrice(newIn),
      outputPerMTokUsd: parsePrice(newOut),
    };
    setModels({ scriptProvider: "custom", customProviderId: id, customProviders: [...customList, added] });
    setAdding(false);
    setAddError(null);
    setNewName("");
    setNewBase("");
    setNewModel("");
    setNewIn("");
    setNewOut("");
    toast.message("Provider added", { description: "Press Save changes at the bottom to keep it." });
  }

  return (
    <div className="space-y-4 sm:col-span-2">
      <div role="radiogroup" aria-label="Writing provider" className="grid gap-3 sm:grid-cols-3">
        {CARDS.map((card) => {
          const on = selectedCard === card.id;
          const Icon = card.icon;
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
                {card.logo ? <ProviderLogo name={card.logo} className="size-5" /> : Icon ? <Icon className="size-5 text-lilac" aria-hidden /> : null}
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

      {provider === "anthropic" ? (
        <Field label="Anthropic model ID" htmlFor="m-script" hint="Any Claude model your Anthropic account can use (for example claude-sonnet-5-5). Anthropic retires model IDs over time; edit it here.">
          <Input
            id="m-script"
            value={draft.models.script}
            onChange={(e) => setModels({ script: e.target.value })}
            className="h-9 font-mono text-[12.5px] sm:max-w-md"
          />
        </Field>
      ) : null}

      {isOpenRouter ? (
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
      ) : null}

      {provider === "local" ? (
        <div className="space-y-4 rounded-2xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12.5px] font-medium">
              <Cpu className="size-4 text-lilac" aria-hidden /> Local model
              <span className="font-normal text-muted-foreground">· runs on this machine, no API bill</span>
            </div>
            <span className="text-[11.5px] tabular-nums text-muted-foreground">$0 in / $0 out per 1M tokens</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Server base URL"
              htmlFor="m-local-url"
              hint="OpenAI-compatible endpoint. Ollama: http://127.0.0.1:11434/v1 · LM Studio: http://127.0.0.1:1234/v1 · llama.cpp: http://127.0.0.1:8080/v1 · vLLM: http://127.0.0.1:8000/v1"
            >
              <Input
                id="m-local-url"
                value={local.baseUrl}
                onChange={(e) => setLocal({ baseUrl: e.target.value })}
                placeholder={DEFAULT_LOCAL_BASE_URL}
                spellCheck={false}
                className="h-9 font-mono text-[12.5px]"
              />
            </Field>
            <Field label="Model ID" htmlFor="m-local-model" hint="Exactly as the server lists it, for example qwen2.5:7b or llama3.2:3b. Discover models fills this in from the server.">
              <Input
                id="m-local-model"
                value={local.model}
                onChange={(e) => setLocal({ model: e.target.value })}
                placeholder="qwen2.5:7b"
                spellCheck={false}
                className="h-9 font-mono text-[12.5px]"
              />
            </Field>
          </div>
          <ModelDiscovery
            baseUrl={local.baseUrl}
            model={local.model}
            result={discover[localKey]}
            busy={discovering === localKey}
            onDiscover={() => void discoverModels(localKey, local.baseUrl, LOCAL_KEY_ENV, (u) => setLocal({ baseUrl: u }))}
            onModel={(m) => setLocal({ model: m })}
          />
          <ProviderKeyInput
            envName={LOCAL_KEY_ENV}
            label="Local server API key"
            optional
            saved={Boolean(keyStatus?.local)}
            onChanged={onKeysChanged}
            placeholder="Only if your local server requires one"
            hint="Leave empty for Ollama, LM Studio or llama.cpp. Stored only in .env."
          />
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            The model runs entirely on your machine, so API cost is $0; speed depends on your hardware. Web research is not available with a local model: Topic to Video
            drafts from the model&apos;s own knowledge and flags factual claims for your approval. Tool use is not required, but the model should follow JSON instructions
            (7B or larger recommended).
          </p>
        </div>
      ) : null}

      {provider === "custom" ? (
        <div className="space-y-4 rounded-2xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12.5px] font-medium">
              <Plug className="size-4 text-lilac" aria-hidden /> Other providers
              <span className="font-normal text-muted-foreground">· any OpenAI-compatible API</span>
            </div>
            {!adding && customList.length > 0 ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
                <Plus data-icon="inline-start" /> Add provider
              </Button>
            ) : null}
          </div>

          {customList.length > 0 && !adding ? (
            <Field label="Active provider" htmlFor="m-custom-provider" hint="The provider name, URL, model and prices are kept with Save changes; its key is saved the moment you press Save next to it.">
              <NativeSelect
                id="m-custom-provider"
                value={activeCustom?.id ?? ""}
                onChange={(e) => setModels({ scriptProvider: "custom", customProviderId: e.target.value })}
                className="sm:max-w-md"
              >
                {customList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.model ? ` · ${p.model}` : " · no model yet"}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}

          {adding || customList.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border bg-panel p-4">
              <div className="text-[12.5px] font-medium">Add a provider</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Provider name" htmlFor="new-provider-name">
                  <Input id="new-provider-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Groq" className="h-9" />
                </Field>
                <Field label="Base URL" htmlFor="new-provider-url" hint="For example https://api.groq.com/openai/v1 · https://api.together.xyz/v1 · https://api.mistral.ai/v1 · https://api.openai.com/v1">
                  <Input id="new-provider-url" value={newBase} onChange={(e) => setNewBase(e.target.value)} placeholder="https://api.groq.com/openai/v1" spellCheck={false} className="h-9 font-mono text-[12.5px]" />
                </Field>
                <Field label="Model ID (optional)" htmlFor="new-provider-model" hint="You can also add it later or fill it in with Discover models.">
                  <Input id="new-provider-model" value={newModel} onChange={(e) => setNewModel(e.target.value)} placeholder="llama-3.3-70b-versatile" spellCheck={false} className="h-9 font-mono text-[12.5px]" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Input $ / 1M" htmlFor="new-provider-in">
                    <Input id="new-provider-in" type="number" min={0} step="0.01" value={newIn} onChange={(e) => setNewIn(e.target.value)} placeholder="0" className="h-9" />
                  </Field>
                  <Field label="Output $ / 1M" htmlFor="new-provider-out">
                    <Input id="new-provider-out" type="number" min={0} step="0.01" value={newOut} onChange={(e) => setNewOut(e.target.value)} placeholder="0" className="h-9" />
                  </Field>
                </div>
              </div>
              {addError ? <p role="alert" className="text-[12px] text-destructive">{addError}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={addCustom}>Add provider</Button>
                {customList.length > 0 ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => { setAdding(false); setAddError(null); }}>Cancel</Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {!adding && activeCustom ? (
            <div className="space-y-4 rounded-xl border border-border bg-panel p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Provider name" htmlFor="m-custom-name" hint={`Key env var: ${customProviderKeyName(activeCustom.id)}`}>
                  <Input id="m-custom-name" value={activeCustom.name} onChange={(e) => updateCustom(activeCustom.id, { name: e.target.value })} className="h-9" placeholder="Groq" />
                </Field>
                <Field label="Base URL" htmlFor="m-custom-url" hint="OpenAI-compatible root, usually ending in /v1.">
                  <Input id="m-custom-url" value={activeCustom.baseUrl} onChange={(e) => updateCustom(activeCustom.id, { baseUrl: e.target.value })} className="h-9 font-mono text-[12.5px]" placeholder="https://api.groq.com/openai/v1" spellCheck={false} />
                </Field>
                <Field label="Model ID" htmlFor="m-custom-model" hint="Exactly as the provider lists it. Discover models fills this in from the server.">
                  <Input id="m-custom-model" value={activeCustom.model} onChange={(e) => updateCustom(activeCustom.id, { model: e.target.value })} className="h-9 font-mono text-[12.5px]" placeholder="llama-3.3-70b-versatile" spellCheck={false} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Input $ / 1M tokens" htmlFor="m-custom-in">
                    <Input
                      id="m-custom-in"
                      type="number"
                      min={0}
                      step="0.01"
                      value={Number.isFinite(activeCustom.inputPerMTokUsd) ? activeCustom.inputPerMTokUsd : ""}
                      onChange={(e) => updateCustom(activeCustom.id, { inputPerMTokUsd: e.target.value === "" ? NaN : Number(e.target.value) })}
                      className="h-9"
                    />
                  </Field>
                  <Field label="Output $ / 1M tokens" htmlFor="m-custom-out">
                    <Input
                      id="m-custom-out"
                      type="number"
                      min={0}
                      step="0.01"
                      value={Number.isFinite(activeCustom.outputPerMTokUsd) ? activeCustom.outputPerMTokUsd : ""}
                      onChange={(e) => updateCustom(activeCustom.id, { outputPerMTokUsd: e.target.value === "" ? NaN : Number(e.target.value) })}
                      className="h-9"
                    />
                  </Field>
                </div>
              </div>

              <ModelDiscovery
                baseUrl={activeCustom.baseUrl}
                model={activeCustom.model}
                result={discover[customKey]}
                busy={discovering === customKey}
                onDiscover={() => void discoverModels(customKey, activeCustom.baseUrl, customProviderKeyName(activeCustom.id), (u) => updateCustom(activeCustom.id, { baseUrl: u }))}
                onModel={(m) => updateCustom(activeCustom.id, { model: m })}
              />

              <ProviderKeyInput
                envName={customProviderKeyName(activeCustom.id)}
                label={`${activeCustom.name || "Provider"} API key`}
                saved={Boolean(keyStatus?.custom[activeCustom.id])}
                onChanged={onKeysChanged}
                hint="Stored only in .env. Most hosted providers need a key; leave it empty for a self-hosted endpoint."
              />

              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-md text-[11.5px] leading-relaxed text-muted-foreground">
                  Web research is not available with other providers: Topic to Video drafts from the model&apos;s own knowledge and flags factual claims for your
                  approval. Prices are only used for cost estimates; provider billing is the source of truth.
                </p>
                <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => removeCustom(activeCustom.id)}>
                  <Trash2 data-icon="inline-start" /> Remove provider
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
