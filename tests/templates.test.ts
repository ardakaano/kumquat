import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/errors";
import { createTemplate, deleteTemplate, findTemplate, getCustomTemplate, importTemplates, listAllTemplates, listCustomTemplates, updateTemplate } from "@/lib/templates";
import { createStyle } from "@/lib/styles";
import { TemplateInputError, normalizeTemplateInput, parseTemplateJson, uniqueTemplateId } from "@/shared/template-input";
import { TEMPLATES, registerTemplates, templateById, templateToJson } from "@/shared/templates";

const issues = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof TemplateInputError) return e.issues;
    throw e;
  }
  throw new Error("expected a TemplateInputError");
};

async function failure(p: Promise<unknown> | (() => unknown)): Promise<ApiError> {
  try {
    await (typeof p === "function" ? p() : p);
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("Expected the call to fail.");
}

function cleanTemplates() {
  for (const t of listCustomTemplates()) deleteTemplate(t.id);
}

describe("template input: JSON a person can write", () => {
  afterEach(() => registerTemplates([]));

  it("needs only a name; everything else falls back to sensible defaults", () => {
    const { template, warnings } = normalizeTemplateInput({ name: "Weekly explainer" });
    expect(template).toMatchObject({
      id: "weekly-explainer",
      name: "Weekly explainer",
      description: "",
      mode: "script",
      language: "en",
      style: "sketchy-halftone",
      format: "9:16",
      targetSeconds: 45,
      captionStyle: "auto",
      hookTitle: false,
      custom: true,
    });
    expect(warnings).toEqual([]);
  });

  it("accepts handy aliases, string numbers and the { template } wrapper", () => {
    const { template, warnings } = normalizeTemplateInput({
      template: { title: "Kısa haber", seconds: "30", caption: "word", hook: true, lang: "tr", styleId: "risograph-editorial", accent: "red" },
    });
    expect(template).toMatchObject({ id: "kisa-haber", name: "Kısa haber", targetSeconds: 30, captionStyle: "word", hookTitle: true, language: "tr", style: "risograph-editorial" });
    expect(warnings).toEqual(["Ignored unknown field “accent”."]);
  });

  it("round-trips an exported template JSON unchanged", () => {
    const t = TEMPLATES[0];
    const json = templateToJson(t);
    const { template } = normalizeTemplateInput(json, { source: "json" });
    expect(template).toMatchObject({ name: t.name, description: t.description, mode: t.mode, language: t.language, style: t.style, format: t.format, targetSeconds: t.targetSeconds, captionStyle: t.captionStyle, hookTitle: t.hookTitle });
  });

  it("explains every problem in plain words, one line each", () => {
    const lines = issues(() => normalizeTemplateInput({ name: "x", mode: "slideshow", language: "de", format: "4:3", targetSeconds: 5, captionStyle: "karaoke", hookTitle: "yes" }));
    const text = lines.join("\n");
    expect(text).toMatch(/name: name needs at least 2 characters/);
    expect(text).toMatch(/mode must be one of/);
    expect(text).toMatch(/language must be one of/);
    expect(text).toMatch(/format must be one of/);
    expect(text).toMatch(/targetSeconds is at least 10/);
    expect(text).toMatch(/captionStyle must be one of/);
    expect(text).toMatch(/hookTitle must be true or false/);
    expect(issues(() => normalizeTemplateInput([{ name: "Nope" }])).join(" ")).toMatch(/A template is a JSON object/);
    expect(issues(() => normalizeTemplateInput({ name: "Long one", targetSeconds: 301 })).join(" ")).toMatch(/targetSeconds is at most 300/);
  });

  it("never collides with a built-in id or an existing one", () => {
    expect(uniqueTemplateId("History 60", [])).toBe("history-60-2");
    expect(uniqueTemplateId("Weekly", ["weekly"])).toBe("weekly-2");
    expect(uniqueTemplateId("Weekly", ["weekly", "weekly-2"])).toBe("weekly-3");
  });

  it("parses one template, a list or { templates } and explains bad JSON", () => {
    expect(parseTemplateJson('{"name":"One"}')).toHaveLength(1);
    expect(parseTemplateJson('[{"name":"One"},{"name":"Two"}]')).toHaveLength(2);
    expect(parseTemplateJson('{"templates":[{"name":"One"}]}')).toHaveLength(1);
    expect(issues(() => parseTemplateJson("  ")).join(" ")).toMatch(/Paste a template/);
    expect(issues(() => parseTemplateJson("{oops")).join(" ")).toMatch(/not valid JSON/);
  });

  it("registers custom templates for templateById without overriding built-ins", () => {
    registerTemplates([
      { ...TEMPLATES[0], id: "my-own", name: "My own", custom: true },
      { ...TEMPLATES[1], id: "history-60", name: "Fake built-in", custom: true },
    ]);
    expect(templateById("history-60")?.name).toBe(TEMPLATES[0].name);
    expect(templateById("my-own")?.name).toBe("My own");
    registerTemplates([]);
    expect(templateById("my-own")).toBeUndefined();
  });
});

describe("template library", () => {
  beforeEach(cleanTemplates);
  afterEach(cleanTemplates);

  it("lists built-ins plus saved templates, and creates, edits and deletes a template", () => {
    const { template } = createTemplate({ name: "Weekly explainer", description: "Short and calm", style: "vintage-engraving", language: "tr", targetSeconds: 30, format: "16:9", captionStyle: "word", hookTitle: true }, "form");
    expect(template).toMatchObject({ id: "weekly-explainer", custom: true, source: "form", style: "vintage-engraving", targetSeconds: 30 });
    expect(listAllTemplates().map((t) => t.id)).toEqual([...TEMPLATES.map((t) => t.id), "weekly-explainer"]);
    expect(findTemplate("weekly-explainer")?.name).toBe("Weekly explainer");
    expect(getCustomTemplate("weekly-explainer")?.description).toBe("Short and calm");

    const updated = updateTemplate("weekly-explainer", { name: "Weekly explainer v2", mode: "topic", style: "minimal-illustrated", targetSeconds: 60 });
    expect(updated.template).toMatchObject({ id: "weekly-explainer", name: "Weekly explainer v2", mode: "topic", style: "minimal-illustrated", targetSeconds: 60, createdAt: template.createdAt });
    expect(updated.template.updatedAt).toBeGreaterThanOrEqual(template.updatedAt!);

    deleteTemplate("weekly-explainer");
    expect(findTemplate("weekly-explainer")).toBeNull();
    expect(listCustomTemplates()).toEqual([]);
  });

  it("validates the style exists and protects built-in templates", async () => {
    const missing = await failure(() => createTemplate({ name: "Ghost style", style: "no-such-style" }));
    expect(missing).toMatchObject({ status: 400, code: "unknown_style" });

    const builtinEdit = await failure(() => updateTemplate("history-60", { name: "Hijacked" }));
    expect(builtinEdit).toMatchObject({ status: 404, code: "builtin_template" });
    const builtinDelete = await failure(() => deleteTemplate("history-60"));
    expect(builtinDelete).toMatchObject({ status: 400, code: "builtin_template" });
    expect(TEMPLATES.find((t) => t.id === "history-60")?.name).toBe("History explainer");

    const bad = await failure(() => createTemplate({ name: "x" }));
    expect(bad).toMatchObject({ status: 400, code: "invalid_template" });
    expect(bad.message).toMatch(/name needs at least 2 characters/);
  });

  it("accepts a custom style from the Style Library", () => {
    const { style } = createStyle({ name: "Ottoman Miniature Test", prompt: "ottoman miniature painting, gold leaf, flat perspective, fine outlines", basedOn: "vintage-engraving" }, "json");
    const { template } = createTemplate({ name: "Miniature history", style: style.id });
    expect(template.style).toBe(style.id);
    expect(templateById(template.id)).toBeUndefined(); // registered only in the browser via /api/templates
  });

  it("imports many templates all-or-nothing", async () => {
    const good = importTemplates(JSON.stringify({ templates: [{ name: "One", targetSeconds: 20 }, { name: "Two", style: "minimal-illustrated", language: "tr" }] }));
    expect(good.templates.map((t) => t.id)).toEqual(["one", "two"]);
    expect(good.warnings).toEqual([]);

    const bad = await failure(() =>
      importTemplates(JSON.stringify({ templates: [{ name: "Three" }, { name: "Four", style: "nope" }] })),
    );
    expect(bad).toMatchObject({ status: 400, code: "invalid_template" });
    expect(bad.message).toMatch(/Nothing was imported/);
    expect(listCustomTemplates().map((t) => t.id)).toEqual(["one", "two"]);
  });

  it("returns readable API errors for the routes", async () => {
    const route = await import("@/app/api/templates/route");
    const one = await import("@/app/api/templates/[id]/route");
    const imp = await import("@/app/api/templates/import/route");
    const call = (url: string, method = "GET", body?: unknown) =>
      new Request(`http://localhost:3000${url}`, { method, headers: { host: "localhost:3000", ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });

    const list = (await (await route.GET(call("/api/templates"))).json()) as { templates: { id: string }[]; styles: { id: string }[] };
    expect(list.templates.length).toBe(TEMPLATES.length);
    expect(list.styles.some((s) => s.id === "vintage-engraving")).toBe(true);

    const created = await route.POST(call("/api/templates", "POST", { template: { name: "Route template", format: "16:9" } }));
    expect(created.status).toBe(201);
    const body = (await created.json()) as { template: { id: string; format: string } };
    expect(body.template).toMatchObject({ id: "route-template", format: "16:9" });

    const fetched = (await (await one.GET(call(`/api/templates/${body.template.id}`), ctx({ id: body.template.id }))).json()) as { template: { name: string } };
    expect(fetched.template.name).toBe("Route template");

    const updated = await one.PUT(call(`/api/templates/${body.template.id}`, "PUT", { template: { name: "Route template 2" } }), ctx({ id: body.template.id }));
    expect(((await updated.json()) as { template: { name: string } }).template.name).toBe("Route template 2");

    const imported = await imp.POST(call("/api/templates/import", "POST", { text: JSON.stringify({ name: "Imported route", style: "minimal-illustrated" }) }));
    expect(imported.status).toBe(201);
    expect(listCustomTemplates().map((t) => t.id).sort()).toEqual([body.template.id, "imported-route"].sort());

    const removed = await one.DELETE(call(`/api/templates/${body.template.id}`, "DELETE"), ctx({ id: body.template.id }));
    expect(removed.status).toBe(200);
    expect(getCustomTemplate(body.template.id)).toBeNull();
  });
});
