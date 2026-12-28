import { getDb, type DB } from "./db";
import { ApiError } from "./errors";
import { assertStyleExists } from "./styles";
import { TEMPLATES, isBuiltInTemplate, type Template, type TemplateSource } from "@/shared/templates";
import { TemplateInputError, normalizeTemplateInput, parseTemplateJson } from "@/shared/template-input";

interface Row {
  id: string;
  name: string;
  template_json: string;
  source: string;
  created_at: number;
  updated_at: number;
}

const plain = (v: unknown) => (v ? ({ ...(v as object) } as Row) : null);

function toTemplate(r: Row): Template {
  const data = JSON.parse(r.template_json) as Partial<Template>;
  return {
    id: r.id,
    name: r.name,
    description: data.description ?? "",
    mode: data.mode ?? "script",
    language: data.language ?? "en",
    style: data.style ?? "sketchy-halftone",
    format: data.format ?? "9:16",
    targetSeconds: data.targetSeconds ?? 45,
    captionStyle: data.captionStyle ?? "auto",
    hookTitle: data.hookTitle ?? false,
    custom: true,
    source: r.source as TemplateSource,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getCustomTemplate(id: string, db: DB = getDb()): Template | null {
  const r = plain(db.prepare("SELECT * FROM custom_templates WHERE id = ?").get(id));
  return r ? toTemplate(r) : null;
}

export function listCustomTemplates(db: DB = getDb()): Template[] {
  return (db.prepare("SELECT * FROM custom_templates ORDER BY created_at, id").all() as unknown[]).map((r) => toTemplate(plain(r)!));
}

/** Built-in templates first, then the user's own in the order they were added. */
export function listAllTemplates(db: DB = getDb()): Template[] {
  return [...TEMPLATES, ...listCustomTemplates(db)];
}

export function findTemplate(id: string, db: DB = getDb()): Template | null {
  return TEMPLATES.find((t) => t.id === id) ?? getCustomTemplate(id, db);
}

function wrapInputError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof TemplateInputError) throw new ApiError(400, e.issues.join("\n"), "invalid_template");
    throw e;
  }
}

/** The fields stored in template_json (identity and bookkeeping live in their own columns). */
function storedJson(t: Template) {
  return {
    name: t.name,
    description: t.description,
    mode: t.mode,
    language: t.language,
    style: t.style,
    format: t.format,
    targetSeconds: t.targetSeconds,
    captionStyle: t.captionStyle,
    hookTitle: t.hookTitle,
  };
}

function insert(template: Template, db: DB) {
  db.prepare("INSERT INTO custom_templates (id, name, template_json, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    template.id,
    template.name,
    JSON.stringify(storedJson(template)),
    template.source ?? "form",
    template.createdAt ?? Date.now(),
    template.updatedAt ?? Date.now(),
  );
}

export function createTemplate(raw: unknown, source: TemplateSource = "form", db: DB = getDb()) {
  const taken = listCustomTemplates(db).map((t) => t.id);
  const { template, warnings } = wrapInputError(() => normalizeTemplateInput(raw, { takenIds: taken, source }));
  assertStyleExists(template.style);
  insert(template, db);
  return { template: getCustomTemplate(template.id, db)!, warnings };
}

export function updateTemplate(id: string, raw: unknown, db: DB = getDb()) {
  const current = getCustomTemplate(id, db);
  if (!current) {
    throw new ApiError(404, isBuiltInTemplate(id) ? "Built-in templates cannot be edited. Duplicate it to make your own version." : "Template not found.", isBuiltInTemplate(id) ? "builtin_template" : "not_found");
  }
  const { template, warnings } = wrapInputError(() => normalizeTemplateInput(raw, { keepId: id, source: current.source }));
  assertStyleExists(template.style);
  const now = Math.max(Date.now(), (current.updatedAt ?? 0) + 1);
  db.prepare("UPDATE custom_templates SET name = ?, template_json = ?, updated_at = ? WHERE id = ?").run(template.name, JSON.stringify(storedJson(template)), now, id);
  return { template: getCustomTemplate(id, db)!, warnings };
}

export function deleteTemplate(id: string, db: DB = getDb()) {
  if (!getCustomTemplate(id, db)) {
    throw new ApiError(isBuiltInTemplate(id) ? 400 : 404, isBuiltInTemplate(id) ? "Built-in templates cannot be deleted." : "Template not found.", isBuiltInTemplate(id) ? "builtin_template" : "not_found");
  }
  db.prepare("DELETE FROM custom_templates WHERE id = ?").run(id);
}

/** Imports one or many templates from JSON. All or nothing: if any entry is invalid, nothing is saved. */
export function importTemplates(text: string, db: DB = getDb()) {
  const items = wrapInputError(() => parseTemplateJson(text));
  if (items.length > 50) throw new ApiError(400, "Import at most 50 templates at a time.", "too_many_templates");
  const taken = listCustomTemplates(db).map((t) => t.id);
  const out: { template: Template; warnings: string[] }[] = [];
  const errors: string[] = [];
  items.forEach((item, i) => {
    try {
      const r = normalizeTemplateInput(item, { takenIds: taken, source: "json" });
      assertStyleExists(r.template.style);
      taken.push(r.template.id);
      out.push(r);
    } catch (e) {
      const label = item && typeof item === "object" && typeof (item as { name?: unknown }).name === "string" ? `“${(item as { name: string }).name}”` : `#${i + 1}`;
      const lines = e instanceof TemplateInputError ? e.issues : [e instanceof Error ? e.message : String(e)];
      errors.push(...lines.map((l) => (items.length > 1 ? `Template ${label}: ${l}` : l)));
    }
  });
  if (errors.length) throw new ApiError(400, `${errors.join("\n")}\nNothing was imported.`, "invalid_template");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of out) insert(r.template, db);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return {
    templates: out.map((r) => getCustomTemplate(r.template.id, db)!),
    warnings: out.flatMap((r) => r.warnings.map((w) => (out.length > 1 ? `${r.template.name}: ${w}` : w))),
  };
}
