import type { Metadata } from "next";
import { Suspense } from "react";
import { StyleEditor } from "@/components/app/StyleEditor";

export const metadata: Metadata = { title: "Edit style" };

export default async function EditStylePage({ params }: PageProps<"/styles/[id]">) {
  const { id } = await params;
  return (
    <Suspense fallback={<div className="p-10 text-sm text-muted-foreground">Loading…</div>}>
      <StyleEditor id={id} />
    </Suspense>
  );
}
