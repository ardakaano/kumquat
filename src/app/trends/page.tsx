import type { Metadata } from "next";
import { TrendsView } from "@/components/app/TrendsView";

export const metadata: Metadata = { title: "Trend Radar" };

export default function TrendsPage() {
  return <TrendsView />;
}
