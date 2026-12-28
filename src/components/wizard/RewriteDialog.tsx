"use client";

import { useEffect, useMemo, useState } from "react";
import { diffWords } from "diff";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/components/common/api";
import { ErrorNote, Field, Note } from "@/components/common/ui";
import type { Bundle } from "@/components/common/types";

interface Proposal {
  original: string;
  proposed: string;
  provider: string;
  originalWords: number;
  proposedWords: number;
  targetWords: number;
  changed: boolean;
}

export function RewriteDialog({ projectId, mode, targetSeconds, onClose, onAccepted }: { projectId: string; mode: "polish" | "fit" | null; targetSeconds: number; onClose: () => void; onAccepted: (b: Bundle) => void }) {
  const [seconds, setSeconds] = useState(targetSeconds);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    setProposal(null);
    setError(null);
    setSeconds(targetSeconds);
  }, [mode, targetSeconds]);

  async function propose() {
    if (!mode) return;
    setLoading(true);
    setError(null);
    try {
      setProposal(await api<Proposal>(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: "propose_rewrite", mode, targetSeconds: seconds } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === "polish") void propose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const parts = useMemo(() => (proposal ? diffWords(proposal.original, proposal.proposed) : []), [proposal]);

  async function accept() {
    if (!proposal || !mode) return;
    setAccepting(true);
    try {
      const b = await api<Bundle>(`/api/projects/${projectId}/actions`, { method: "POST", json: { action: "accept_rewrite", text: proposal.proposed, label: mode === "polish" ? "Polish copy" : "Fit to duration" } });
      toast.success("Change applied. The previous script is saved in version history.");
      onAccepted(b);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not apply the change");
    } finally {
      setAccepting(false);
    }
  }

  return (
    <Dialog open={mode !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{mode === "polish" ? "Polish copy" : "Fit to duration"}</DialogTitle>
          <DialogDescription>Nothing changes until you accept. Your current script is saved first, so this is always reversible.</DialogDescription>
        </DialogHeader>

        {mode === "fit" && !proposal ? (
          <div className="flex items-end gap-3">
            <Field label="Target length (seconds)" htmlFor="fit-sec" className="w-48">
              <Input id="fit-sec" type="number" min={10} max={300} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className="h-9" />
            </Field>
            <Button onClick={propose} disabled={loading || !(seconds >= 10)}>{loading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Propose a version</Button>
          </div>
        ) : null}

        {loading && mode === "polish" ? <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Asking the writing model to polish the script…</div> : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}

        {proposal ? (
          <div className="min-h-0 space-y-3 overflow-auto">
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted-foreground">
              <span>{proposal.originalWords} → <b className="text-foreground">{proposal.proposedWords}</b> words</span>
              {mode === "fit" ? <span>target ≈ {proposal.targetWords} words</span> : null}
              <span>{proposal.provider === "anthropic" ? "Written by Claude" : proposal.provider === "openrouter" ? "Written by OpenRouter" : proposal.provider === "local-model" ? "Written by the local model" : proposal.provider === "custom" ? "Written by your other provider" : "Local trim (no AI): keeps leading sentences only"}</span>
            </div>
            {!proposal.changed ? <Note>No change was proposed. The script already fits.</Note> : null}
            <div className="max-h-[46vh] overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-4 text-[13.5px] leading-relaxed" aria-label="Changes">
              {parts.map((p, i) =>
                p.added ? (
                  <ins key={i} className="rounded-sm bg-success/20 text-success no-underline">{p.value}</ins>
                ) : p.removed ? (
                  <del key={i} className="rounded-sm bg-destructive/15 text-destructive/90">{p.value}</del>
                ) : (
                  <span key={i}>{p.value}</span>
                ),
              )}
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Discard</Button>
          {mode === "fit" && proposal ? <Button variant="outline" onClick={() => setProposal(null)}>Change target</Button> : null}
          <Button onClick={accept} disabled={!proposal || !proposal.changed || accepting}><Check data-icon="inline-start" /> {accepting ? "Applying…" : "Accept changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
