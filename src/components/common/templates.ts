"use client";

import { useMemo } from "react";
import { useApi } from "@/components/common/api";
import { TEMPLATES, registerTemplates, type Template } from "@/shared/templates";

export interface TemplateStyleOption {
  id: string;
  name: string;
  custom?: boolean;
}

export interface TemplatesPayload {
  templates: Template[];
  styles: TemplateStyleOption[];
}

/** Every template (built-in first, then the user's). Registers custom ones so `templateById` resolves them in the browser. */
export function useTemplates() {
  const { data, loading, error, refresh } = useApi<TemplatesPayload>("/api/templates");
  const templates = useMemo(() => {
    const list = data?.templates ?? TEMPLATES;
    registerTemplates(list.filter((t) => t.custom));
    return list;
  }, [data]);
  return {
    templates,
    custom: templates.filter((t) => t.custom),
    builtIn: templates.filter((t) => !t.custom),
    styles: data?.styles ?? [],
    loading: loading && !data,
    error,
    refresh,
  };
}
