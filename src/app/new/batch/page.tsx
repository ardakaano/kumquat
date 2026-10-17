import type { Metadata } from "next";
import { BatchNew } from "@/components/wizard/BatchNew";

export const metadata: Metadata = { title: "Batch from CSV" };

export default function BatchNewPage() {
  return <BatchNew />;
}
