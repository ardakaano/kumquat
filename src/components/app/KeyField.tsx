"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/common/api";
import { ProviderLogo } from "@/components/common/ProviderLogo";

export type KeyStatusName = "anthropic" | "openrouter" | "fal" | "elevenlabs" | "treg";

export interface KeyFieldConfig {
  /** Environment variable name written to .env. */
  name: "ANTHROPIC_API_KEY" | "OPENROUTER_API_KEY" | "FAL_KEY" | "ELEVENLABS_API_KEY" | "TREG_TOKEN";
  /** Field in /api/health and /api/settings `keys`. */
  status: KeyStatusName;
  /** Provider logo key in ProviderLogo. */
  logo: string;
  usedFor: string;
}

export const KEY_FIELDS: readonly KeyFieldConfig[] = [
  { name: "ANTHROPIC_API_KEY", status: "anthropic", logo: "anthropic", usedFor: "Writing: Claude models for scripts, storyboards, styles" },
  { name: "OPENROUTER_API_KEY", status: "openrouter", logo: "openrouter", usedFor: "Writing: DeepSeek, MiniMax and other OpenRouter models" },
  { name: "FAL_KEY", status: "fal", logo: "fal", usedFor: "Illustrations (fal.ai)" },
  { name: "ELEVENLABS_API_KEY", status: "elevenlabs", logo: "elevenlabs", usedFor: "Narration and transcription (ElevenLabs)" },
  { name: "TREG_TOKEN", status: "treg", logo: "treg", usedFor: "TikTok trend research (Trend Radar, your treg token; new? go.treg.to/arda)" },
];

export function KeyField({ name, set, usedFor, logo, onChanged }: { name: string; set: boolean; usedFor: string; logo: string; onChanged: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean | null; detail: string } | null>(null);
  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await api<{ ok: boolean | null; detail: string }>("/api/settings/keys/test", { method: "POST", json: { name } }));
    } catch (e) {
      setResult({ ok: false, detail: e instanceof Error ? e.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  };
  const save = async (next: string | null) => {
    setBusy(true);
    try {
      await api("/api/settings/keys", { method: "PUT", json: { [name]: next } });
      toast.success(next === null ? `${name} removed` : `${name} saved. It is active now, no restart needed.`);
      setValue("");
      setResult(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the key");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-border bg-background px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-background">
            <ProviderLogo name={logo} className={logo === "fal" ? "h-3.5" : "size-4.5"} />
          </span>
          <div className="min-w-0">
            <div className="font-mono text-[12.5px]">{name}</div>
            <div className="text-[11.5px] text-muted-foreground">{usedFor}</div>
          </div>
        </div>
        {set ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-success"><CheckCircle2 className="size-4" /> Set</span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-warning"><CircleAlert className="size-4" /> Not set</span>
        )}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) void save(value);
        }}
      >
        <Input
          type="password"
          name={`kumquat-${name}`}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={set ? "Paste a new key to replace it" : "Paste your key here"}
          aria-label={`${name} value`}
          className="h-8 font-mono text-[12px]"
        />
        <Button type="submit" size="sm" disabled={busy || !value.trim()}>Save</Button>
        {set ? (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm(`Remove ${name}? Live generation that needs it will stop working.`) && void save(null)}>Remove</Button>
        ) : null}
      </form>
      {set ? (
        <div className="mt-2.5 flex items-start gap-2">
          <Button type="button" size="xs" variant="outline" disabled={testing} onClick={test}>{testing ? "Testing…" : "Test (free)"}</Button>
          {result ? <p role="status" className={`text-[11.5px] leading-snug ${result.ok === true ? "text-success" : result.ok === false ? "text-destructive" : "text-warning"}`}>{result.detail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
