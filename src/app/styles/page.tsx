import type { Metadata } from "next";
import { StylesView } from "@/components/app/StylesView";

export const metadata: Metadata = { title: "Style Library" };

export default function StylesPage() {
  return <StylesView />;
}
