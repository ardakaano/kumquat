import type { Metadata } from "next";
import { Suspense } from "react";
import { NewVideoWizard } from "@/components/wizard/NewVideoWizard";

export const metadata: Metadata = { title: "New Video" };

export default function NewVideoPage() {
  return (
    <Suspense fallback={<div className="p-10 text-sm text-muted-foreground">Loading…</div>}>
      <NewVideoWizard />
    </Suspense>
  );
}
