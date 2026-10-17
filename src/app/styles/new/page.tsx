import type { Metadata } from "next";
import { Suspense } from "react";
import { StyleEditor } from "@/components/app/StyleEditor";

export const metadata: Metadata = { title: "New style" };

export default function NewStylePage() {
  return (
    <Suspense fallback={<div className="p-10 text-sm text-muted-foreground">Loading…</div>}>
      <StyleEditor />
    </Suspense>
  );
}
