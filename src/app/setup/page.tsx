import type { Metadata } from "next";
import { SetupWizard } from "@/components/app/SetupWizard";

export const metadata: Metadata = { title: "Setup" };

export default function SetupPage() {
  return <SetupWizard />;
}
