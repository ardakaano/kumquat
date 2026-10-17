import type { Metadata } from "next";
import { BatchView } from "@/components/app/BatchView";

export const metadata: Metadata = { title: "Batch" };

export default async function BatchPage({ params }: PageProps<"/batches/[id]">) {
  const { id } = await params;
  return <BatchView id={id} />;
}
