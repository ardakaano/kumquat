import { api } from "@/components/common/api";
import { sampleFor } from "@/shared/samples";
import type { Language } from "@/shared/types";

/** Creates the built-in DEMO project for a language and returns its id. Makes no paid calls. */
export async function createDemoProject(language: Language) {
  const sample = sampleFor(language);
  const created = await api<{ project: { id: string } }>("/api/projects", {
    method: "POST",
    json: {
      mode: "script",
      title: sample.title,
      language: sample.language,
      style: sample.style,
      format: "9:16",
      targetSeconds: 45,
      demo: true,
      keepScript: true,
      scriptText: sample.script,
      options: { hookTitle: true },
    },
  });
  await api(`/api/projects/${created.project.id}/actions`, { method: "POST", json: { action: "approve_script" } });
  return created.project.id;
}
