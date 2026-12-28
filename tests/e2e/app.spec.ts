import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, request as pwRequest, test, type Page } from "@playwright/test";

// Every project a test creates is removed afterwards so the app's real library stays clean.
const created = new Set<string>();
const createdStyles = new Set<string>();
test.beforeEach(({ page }) => {
  page.on("response", async (r) => {
    if (r.request().method() === "POST" && /\/api\/projects$/.test(new URL(r.url()).pathname) && r.ok()) {
      const body = (await r.json().catch(() => null)) as { project?: { id: string } } | null;
      if (body?.project?.id) created.add(body.project.id);
    }
    if (r.request().method() === "POST" && /\/api\/styles(\/import)?$/.test(new URL(r.url()).pathname) && r.ok()) {
      const body = (await r.json().catch(() => null)) as { style?: { id: string }; styles?: { id: string }[] } | null;
      for (const s of [body?.style, ...(body?.styles ?? [])]) if (s?.id) createdStyles.add(s.id);
    }
  });
});
test.afterAll(async () => {
  const api = await pwRequest.newContext({ baseURL: process.env.BASE_URL ?? "http://127.0.0.1:3000" });
  for (const id of created) await api.delete(`/api/projects/${id}`);
  for (const id of createdStyles) await api.delete(`/api/styles/${id}`);
  await api.dispose();
});

const noHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

async function confirmLanguageAndVoice(page: Page, language: "English" | "Türkçe", opts: { voice?: boolean } = {}) {
  await page.getByRole("radio", { name: new RegExp(`^${language}`) }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  if (opts.voice !== false) {
    await page.getByRole("radiogroup", { name: "Narration voice" }).getByRole("radio").first().click();
    await page.getByRole("button", { name: /Use this voice/ }).click();
    await expect(page.getByText(/Voice confirmed/)).toBeVisible();
  }
}

async function createStoryboardViaWizard(page: Page) {
  await page.goto("/new");
  await page.getByRole("button", { name: /Script to Video/ }).click();
  await page.getByRole("button", { name: "Insert English sample" }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the look and sound" })).toBeVisible();
  const demo = page.getByRole("switch", { name: "DEMO mode" });
  if ((await demo.getAttribute("aria-checked")) !== "true") await demo.click();
  await confirmLanguageAndVoice(page, "English");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the illustration model" })).toBeVisible();
  await expect(page.getByText(/DEMO mode draws procedural placeholder art/)).toBeVisible();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Review the narration" })).toBeVisible();
  await expect(page.getByText("Script locked: spoken text is verbatim")).toBeVisible();
  await page.getByRole("button", { name: /Approve script & build storyboard/ }).click();
  await expect(page.getByRole("heading", { name: "Your storyboard is ready" })).toBeVisible();
  await page.getByRole("button", { name: /Open storyboard editor/ }).click();
  await expect(page).toHaveURL(/\/projects\//);
}

test("navigation works and nothing 404s at 1280px", async ({ page }) => {
  for (const [path, heading] of [["/projects", "Projects"], ["/new", "What are you starting from?"], ["/templates", "Templates"], ["/styles", "Style Library"], ["/settings", "Settings"]] as const) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await noHorizontalScroll(page);
  }
});

test("first run: the setup wizard checks the system, saves defaults and opens the first video", async ({ page, request }) => {
  test.setTimeout(120_000);
  const before = await (await request.get("/api/settings")).json();
  try {
    // Start as a fresh install: the root URL shows the wizard and the app chrome stays hidden.
    await request.post("/api/onboarding", { data: { completed: false } });
    await page.goto("/");
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole("heading", { level: 1, name: "Welcome to Kumquat" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Setup progress" })).toHaveAttribute("aria-valuenow", "1");
    await expect(page.getByRole("link", { name: "Projects" })).toHaveCount(0);
    await page.getByRole("button", { name: "Get started" }).click();

    // System check reads the real /api/health endpoint.
    await expect(page.getByRole("heading", { level: 1, name: "System check" })).toBeVisible();
    await expect(page.getByText(/FFmpeg \d/)).toBeVisible();
    await expect(page.getByText("Worker online")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();

    // Providers step: DEMO is the free default; choosing live reveals the key fields.
    await expect(page.getByRole("heading", { level: 1, name: "How do you want to work?" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /DEMO mode/ })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("radio", { name: /Connect providers/ }).click();
    await expect(page.getByLabel("ANTHROPIC_API_KEY value")).toBeVisible();
    await expect(page.getByLabel("ANTHROPIC_API_KEY value")).toHaveAttribute("type", "password");
    await page.getByRole("radio", { name: /DEMO mode/ }).click();
    await expect(page.getByLabel("ANTHROPIC_API_KEY value")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();

    // Defaults are saved before leaving the step.
    await expect(page.getByRole("heading", { level: 1, name: "Defaults for new videos" })).toBeVisible();
    await page.getByLabel("Default language").selectOption("tr");
    await page.getByLabel("Default format").selectOption("16:9");
    await page.getByLabel("Default length (seconds)").fill("30");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "You're all set" })).toBeVisible();
    await expect(page.getByText(/Defaults · Türkçe · 16:9 · 30 s/)).toBeVisible();
    const saved = await (await request.get("/api/settings")).json();
    expect(saved.settings.defaults.language).toBe("tr");
    expect(saved.settings.defaults.format).toBe("16:9");
    expect(saved.settings.defaults.targetSeconds).toBe(30);

    await page.getByRole("button", { name: "Create my first video" }).click();
    await expect(page).toHaveURL(/\/new$/);
    expect((await (await request.get("/api/onboarding")).json()).onboarding.completed).toBe(true);

    // Later visits to the root go straight to the library, and the wizard can be reopened from Settings.
    await page.goto("/");
    await expect(page).toHaveURL(/\/projects$/);
    await page.goto("/settings");
    await page.getByRole("link", { name: "Setup wizard" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole("heading", { level: 1, name: "Welcome to Kumquat" })).toBeVisible();
  } finally {
    await request.put("/api/settings", { data: before.settings });
  }
});

test("templates: create a template, use it in the wizard, import and delete one", async ({ page }) => {
  await page.goto("/templates");
  await expect(page.getByRole("heading", { name: "Templates", level: 1 })).toBeVisible();

  // New template from the form
  await page.getByRole("button", { name: "New template" }).first().click();
  await expect(page.getByRole("heading", { name: "New template" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("E2E weekly explainer");
  await page.getByLabel("Description (optional)", { exact: true }).fill("Created in a browser test");
  await page.getByLabel("Starts from", { exact: true }).selectOption("topic");
  await page.getByLabel("Language", { exact: true }).selectOption("tr");
  await page.getByLabel("Style", { exact: true }).selectOption("vintage-engraving");
  await page.getByLabel("Format", { exact: true }).selectOption("16:9");
  await page.getByLabel("Target length (seconds)", { exact: true }).fill("30");
  await page.getByLabel("Captions", { exact: true }).selectOption("word");
  await page.getByRole("switch", { name: "Show the hook as an on-screen title" }).click();
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page.getByRole("heading", { name: "New template" })).toHaveCount(0);

  const yours = page.getByRole("region", { name: /Your templates/ });
  const card = yours.getByRole("listitem").filter({ hasText: "E2E weekly explainer" });
  await expect(card).toBeVisible();
  for (const text of ["Topic to Video", "Türkçe", "30s", "16:9", "Vintage Engraving", "captions: word"]) await expect(card).toContainText(text);

  // Use template opens the wizard with the template's values
  await card.getByRole("link", { name: /Use template/ }).click();
  await expect(page).toHaveURL(/\/new\?template=e2e-weekly-explainer$/);
  await expect(page.getByLabel("Topic", { exact: true })).toBeVisible(); // topic mode was applied; wizard starts at Source

  // Import JSON from the templates page
  await page.goto("/templates");
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page.getByLabel("Template JSON").fill(JSON.stringify({ name: "Imported template", description: "Pasted in a test", style: "minimal-illustrated", language: "en", targetSeconds: 20, mode: "script" }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const imported = page.getByRole("region", { name: /Your templates/ }).getByRole("listitem").filter({ hasText: "Imported template" });
  await expect(imported).toBeVisible();
  await expect(imported).toContainText("20s");

  // A broken import explains what is wrong and adds nothing
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page.getByLabel("Template JSON").fill(JSON.stringify({ name: "Broken import", targetSeconds: 2 }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText(/targetSeconds is at least 10/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Broken import")).toHaveCount(0);

  // Delete the imported template after confirmation
  await page.getByRole("button", { name: "Delete Imported template" }).click();
  await expect(page.getByRole("heading", { name: /Delete “Imported template”/ })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("region", { name: /Your templates/ }).getByRole("listitem").filter({ hasText: "Imported template" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /Your templates/ })).toContainText("E2E weekly explainer");
});

test("wizard → storyboard → editor, script stays locked, keyboard works", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createStoryboardViaWizard(page);

  await expect(page.getByRole("region", { name: "Storyboard" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Preview" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Details" })).toBeVisible();
  const cards = page.getByRole("list", { name: "Scenes" }).getByRole("button", { name: /^Scene \d+$/ });
  expect(await cards.count()).toBeGreaterThanOrEqual(7);
  await noHorizontalScroll(page);

  await expect(page.getByRole("heading", { name: "Scene 1" })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("heading", { name: "Scene 2" })).toBeVisible();

  await expect(page.getByRole("textbox", { name: "Spoken text" })).toHaveAttribute("readonly", "");
  await page.getByRole("tab", { name: "Script" }).click();
  await expect(page.getByRole("textbox", { name: "Script" })).toHaveAttribute("readonly", "");
  await expect(page.getByText(/Scenes match the script word for word/)).toBeVisible();

  const play = page.getByRole("button", { name: /^Play/ }).first();
  await expect(play).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /^Pause/ }).first()).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /^Play/ }).first()).toBeVisible();

  await page.getByRole("button", { name: /Review cost & generate/ }).click();
  await expect(page.getByText("No paid API calls are made.")).toBeVisible();
  await page.getByRole("button", { name: "Not yet" }).click();
  expect(errors).toEqual([]);
});

const ARTICLE = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} explains how the printing press changed the way people shared ideas across Europe, and why that mattered for scholars, merchants and ordinary readers alike.`).join(" ");

async function bundleOf(page: Page) {
  const id = new URL(page.url()).searchParams.get("project");
  expect(id).toBeTruthy();
  return (await (await page.request.get(`/api/projects/${id}`)).json()) as { project: { audio: unknown; source: Record<string, unknown>; scriptText: string }; scenes: unknown[]; activeJob: unknown; job: unknown };
}

async function toSettings(page: Page, opts: { voice?: boolean } = {}) {
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the look and sound" })).toBeVisible();
  const demo = page.getByRole("switch", { name: "DEMO mode" });
  if ((await demo.getAttribute("aria-checked")) !== "true") await demo.click();
  await confirmLanguageAndVoice(page, "English", opts);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the illustration model" })).toBeVisible();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Review the narration" })).toBeVisible();
}

test("language and voice are never assumed: Continue stays locked until both are confirmed", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: /Script to Video/ }).click();
  await page.getByRole("button", { name: "Türkçe örnek betik" }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the look and sound" })).toBeVisible();
  const demo = page.getByRole("switch", { name: "DEMO mode" });
  if ((await demo.getAttribute("aria-checked")) !== "true") await demo.click();

  const next = page.getByRole("button", { name: /Continue/ });
  await expect(next).toBeDisabled();
  await expect(page.getByText(/To continue: confirm the language and choose and confirm a voice/)).toBeVisible();
  // the sample script suggests Türkçe, but a suggestion is not a choice
  await expect(page.getByRole("radio", { name: /^Türkçe/ })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("Suggested · click to confirm")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Narration voice" })).toHaveCount(0);

  // choosing English for a Turkish text warns, but the user is in control
  await page.getByRole("radio", { name: /^English/ }).click();
  await expect(page.getByText(/looks Turkish, but English is selected/)).toBeVisible();
  await page.getByRole("radio", { name: /^Türkçe/ }).click();
  await expect(page.getByText(/looks Turkish, but English is selected/)).toHaveCount(0);
  await expect(next).toBeDisabled();

  const group = page.getByRole("radiogroup", { name: "Narration voice" });
  await group.getByRole("radio").first().click();
  await expect(next).toBeDisabled();
  await expect(page.getByRole("button", { name: /^Use this voice/ })).toBeVisible();
  await page.getByRole("button", { name: /^Use this voice/ }).click();
  await expect(page.getByText(/Voice confirmed/)).toBeVisible();
  await expect(next).toBeEnabled();

  // changing the language withdraws the voice confirmation
  await page.getByRole("radio", { name: /^English/ }).click();
  await expect(page.getByText(/Voice confirmed/)).toHaveCount(0);
  await expect(next).toBeDisabled();
});

test("live mode: the illustration model is chosen, never assumed, and is saved on the project", async ({ page, request }) => {
  const res = await request.post("/api/projects", { data: { mode: "script", language: "en", style: "vintage-engraving", format: "9:16", targetSeconds: 45, demo: false, scriptText: "In the 1450s a goldsmith in Mainz built a machine that copied words faster than any scribe alive. Within fifty years millions of books were in circulation.", options: { languageConfirmed: true, voiceConfirmed: true, voiceId: "voice-test", voiceLabel: "Test voice" } } });
  const { project } = (await res.json()) as { project: { id: string; options: { imageModel: string } } };
  created.add(project.id);
  expect(project.options.imageModel).toBe("");

  // resuming a live draft whose model was never chosen lands on the model step
  await page.goto(`/new?project=${project.id}`);
  await expect(page.getByRole("heading", { name: "Choose the illustration model" })).toBeVisible();
  const next = page.getByRole("button", { name: /Continue/ });
  await expect(next).toBeDisabled();
  await expect(page.getByText(/To continue: choose an illustration model/)).toBeVisible();
  const group = page.getByRole("radiogroup", { name: "Illustration model" });
  await expect(group.getByRole("radio").first()).toBeVisible();
  await expect(group.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByText("Your Settings default · click to choose")).toBeVisible();
  await expect(group.getByText(/per image/).first()).toBeVisible();

  await group.getByRole("radio", { name: /Seedream V5 Flash/ }).click();
  await expect(page.getByText("Chosen", { exact: true })).toBeVisible();
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page.getByRole("heading", { name: "Review the narration" })).toBeVisible();

  const saved = (await (await request.get(`/api/projects/${project.id}`)).json()) as { project: { options: { imageModel: string } }; plan?: { estimate: { lines: { id: string; unitPriceUsd: number; label: string }[] } } };
  expect(saved.project.options.imageModel).toBe("bytedance/seedream/v5/flash/text-to-image");

  // going back keeps the choice
  await page.getByRole("button", { name: /^Back$/ }).click();
  await expect(page.getByRole("radio", { name: /Seedream V5 Flash/ })).toHaveAttribute("aria-checked", "true");
});

test("generation is blocked at the last gate until language and voice are confirmed (demo shortcut path)", async ({ page, request }) => {
  const res = await request.post("/api/projects", { data: { mode: "script", language: "en", style: "sketchy-halftone", format: "9:16", targetSeconds: 45, demo: true, scriptText: "In the 1450s a goldsmith in Mainz built a machine that copied words faster than any scribe alive. Within fifty years millions of books were in circulation." } });
  const { project } = (await res.json()) as { project: { id: string } };
  created.add(project.id);
  await request.post(`/api/projects/${project.id}/actions`, { data: { action: "approve_script" } });
  await page.goto(`/projects/${project.id}`);
  await page.getByRole("button", { name: /Review cost & generate/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/confirm the content language and the narration voice/i)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Approve & generate" })).toBeDisabled();
  await dialog.getByRole("radio", { name: /^English/ }).click();
  await dialog.getByRole("radiogroup", { name: "Narration voice" }).getByRole("radio").first().click();
  await dialog.getByRole("button", { name: /^Use this voice/ }).click();
  await dialog.getByRole("button", { name: "Confirm and continue" }).click();
  await expect(dialog.getByRole("button", { name: "Approve & generate" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Not yet" }).click();
});

test("style library: add a style from plain words (free), see it in the wizard, readable JSON errors, delete", async ({ page }) => {
  const name = `E2E Ink ${Date.now().toString(36)}`;
  await page.goto("/styles");
  await page.getByRole("link", { name: "New style" }).first().click();
  await expect(page.getByRole("heading", { name: "Add a style" })).toBeVisible();
  await page.getByLabel("Name").first().fill(name);
  await page.getByLabel("Describe the look").fill("Karakalem eskiz, mürekkep lekeleri, krem kağıt #F3EAD3 ve koyu kahve #2A1E14 ile sade bir anlatım");
  await page.getByRole("button", { name: /Use my words/ }).click();
  await expect(page.getByLabel("Placeholder art and defaults from")).toHaveValue("sketchy-halftone");
  await expect(page.getByText(/looks Turkish/)).toBeVisible();
  await page.getByRole("radio", { name: "Playfair Display" }).click();
  await page.getByRole("button", { name: "Add to library" }).click();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(page.getByText(/yours · from your words/).first()).toBeVisible();

  await page.getByRole("button", { name: "Import JSON" }).click();
  await page.getByRole("textbox", { name: "Style JSON" }).fill('{ "name": "Broken", "palette": { "paper": "beige" } }');
  await page.getByRole("dialog").getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText(/prompt: prompt is required/)).toBeVisible();
  await expect(page.getByText(/palette\.paper: use a hex colour/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await page.goto("/new");
  await page.getByRole("button", { name: /Script to Video/ }).click();
  await page.getByRole("button", { name: "Insert English sample" }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  const picker = page.getByRole("radiogroup", { name: "Visual style" });
  await expect(picker.getByRole("radio", { name: new RegExp(name) })).toBeVisible();
  await picker.getByRole("radio", { name: new RegExp(name) }).click();
  await expect(picker.getByRole("radio", { name: new RegExp(name) })).toHaveAttribute("aria-checked", "true");

  // a style in use cannot be deleted: the wizard draft does not use it yet, so deleting works
  await page.goto("/styles");
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { name, level: 2 })).toHaveCount(0);
});

test("caption look: font, letter case and background chosen in the wizard are saved on the project", async ({ page, request }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: /Script to Video/ }).click();
  await page.getByRole("button", { name: "Türkçe örnek betik" }).click();
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the look and sound" })).toBeVisible();
  const demo = page.getByRole("switch", { name: "DEMO mode" });
  if ((await demo.getAttribute("aria-checked")) !== "true") await demo.click();
  await confirmLanguageAndVoice(page, "Türkçe");

  const look = page.getByRole("region", { name: "Caption look" });
  await look.getByRole("radio", { name: "Montserrat" }).click();
  await look.getByRole("radio", { name: "ALL CAPS" }).click();
  await look.getByRole("radio", { name: "No box" }).click();
  await look.getByRole("radio", { name: "Outline" }).click();
  await look.getByRole("radio", { name: "XL" }).click();
  // Turkish capitals in the preview: İ and I are kept apart
  await expect(look.getByRole("img", { name: "Caption preview" })).toContainText("İSTANBUL'DA IŞIK");
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page.getByRole("heading", { name: "Choose the illustration model" })).toBeVisible();

  const id = new URL(page.url()).searchParams.get("project")!;
  const b = (await (await request.get(`/api/projects/${id}`)).json()) as { project: { options: { captionLook: Record<string, unknown> } } };
  expect(b.project.options.captionLook).toMatchObject({ font: "montserrat", textCase: "upper", background: "none", effect: "outline", size: "xl" });
});

test("document → editable narration draft; nothing is generated before approval (acceptance C)", async ({ page }) => {
  await page.goto("/new");
  await page.getByRole("button", { name: /Document to Video/ }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "brief.txt", mimeType: "text/plain", buffer: Buffer.from(ARTICLE) });
  await expect(page.getByText(/words extracted/)).toBeVisible();
  await toSettings(page);

  await expect(page.getByRole("heading", { name: "Draft the narration" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Narration script" })).toHaveCount(0);
  await page.getByRole("button", { name: "Draft narration" }).click();
  const box = page.getByRole("textbox", { name: "Narration script" });
  await expect(box).toBeVisible();
  await expect(box).not.toHaveAttribute("readonly", "");
  await box.fill(`${await box.inputValue()} I added this sentence myself.`);
  await expect(page.getByText("Source · not spoken")).toBeVisible();
  await expect(page.getByText("Extractive draft (no AI)")).toBeVisible();

  const b = await bundleOf(page);
  expect(b.project.audio).toBeNull();
  expect(b.scenes).toHaveLength(0);
  expect(b.job).toBeNull();
});

test("audio → your recording is used as-is, with a transcript you can correct (acceptance D, set-up)", async ({ page }) => {
  const wav = path.join(os.tmpdir(), `ff-voice-${process.pid}.wav`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=250:duration=8", "-ar", "44100", "-ac", "1", wav]);
  await page.goto("/new");
  await page.getByRole("button", { name: /Audio to Video/ }).click();
  await expect(page.getByText(/does not.* call ElevenLabs for narration/)).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles(wav);
  await expect(page.getByText(/video length will follow this audio/)).toBeVisible();
  await page.getByRole("textbox", { name: "Transcript" }).fill("This is the transcript of the supplied recording. Captions are timed from it. It can be corrected.");
  await toSettings(page, { voice: false });
  await expect(page.getByRole("textbox", { name: "Narration script" })).toHaveValue(/supplied recording/);
  await page.getByRole("button", { name: /Approve script & build storyboard/ }).click();
  await expect(page.getByRole("heading", { name: "Your storyboard is ready" })).toBeVisible();
  const b = await bundleOf(page);
  expect(b.scenes.length).toBeGreaterThan(0);
  expect(b.project.audio).toBeNull();
  fs.rmSync(wav, { force: true });
});

test("a narrow screen says the full editor is for desktop", async ({ page }) => {
  await createStoryboardViaWizard(page);
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(page.getByText(/designed for a desktop-width screen/)).toBeVisible();
});

test("settings: keys are entered in masked fields and never shown back", async ({ page }) => {
  await page.goto("/settings");
  for (const name of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "FAL_KEY", "ELEVENLABS_API_KEY", "TREG_TOKEN"]) {
    const field = page.getByLabel(`${name} value`);
    await expect(field).toBeVisible();
    await expect(field).toHaveAttribute("type", "password");
    await expect(field).toHaveValue("");
  }
  await expect(page.getByText(/Not set|Set/).first()).toBeVisible();
  // Writing provider cards: Anthropic direct, DeepSeek and MiniMax through OpenRouter.
  await expect(page.getByRole("radiogroup", { name: "Writing provider" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Anthropic/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /DeepSeek/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /MiniMax/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Local model/ })).toBeVisible();
  await expect(page.getByRole("radio", { name: /Other providers/ })).toBeVisible();
  const api = await (await page.request.get("/api/settings")).text();
  expect(api).not.toMatch(/sk-ant|sk_[a-z0-9]{8}/i);
});

test("settings: a local model and another OpenAI-compatible provider can be configured", async ({ page, request }) => {
  const before = await (await request.get("/api/settings")).json();
  let discoverRequests = 0;
  await page.route("**/api/settings/writing/models", async (route) => {
    discoverRequests++;
    const body = route.request().postDataJSON() as { baseUrl?: string };
    await route.fulfill({
      json: { ok: true, models: ["llama3.2:3b", "qwen2.5:7b"], baseUrl: (body.baseUrl ?? "").replace(/\/+$/, ""), detail: "Connected. 2 models found." },
    });
  });
  try {
    await page.goto("/settings");

    // Local model: any OpenAI-compatible local server, free, no key required.
    await page.getByRole("radio", { name: /Local model/ }).click();
    await expect(page.getByLabel("Server base URL")).toHaveValue("http://127.0.0.1:11434/v1");
    await page.getByLabel("Server base URL").fill("http://127.0.0.1:1234/v1");
    await expect(page.getByLabel("Model ID", { exact: true })).toHaveValue("");
    await page.getByRole("button", { name: "Discover models" }).click();
    await expect(page.getByText("Connected. 2 models found.")).toBeVisible();
    await page.getByLabel("Discovered models").selectOption("llama3.2:3b");
    await expect(page.getByLabel("Model ID", { exact: true })).toHaveValue("llama3.2:3b");
    await expect(page.getByText("KUMQUAT_LOCAL_API_KEY", { exact: true })).toBeVisible();

    // Other providers: add a named OpenAI-compatible provider, a model and its prices.
    await page.getByRole("radio", { name: /Other providers/ }).click();
    await expect(page.getByText("Add a provider")).toBeVisible();
    await page.getByLabel("Provider name", { exact: true }).fill("Groq");
    await page.getByLabel("Base URL", { exact: true }).fill("https://api.groq.com/openai/v1");
    await page.getByLabel("Model ID (optional)").fill("llama-3.3-70b-versatile");
    await page.getByLabel("Input $ / 1M", { exact: true }).fill("0.59");
    await page.getByLabel("Output $ / 1M", { exact: true }).fill("0.79");
    await page.getByRole("button", { name: "Add provider" }).click();
    await expect(page.getByLabel("Active provider")).toHaveValue("groq");
    await expect(page.getByText("KUMQUAT_PROVIDER_GROQ_API_KEY", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Model ID", { exact: true })).toHaveValue("llama-3.3-70b-versatile");

    // The provider key is write-only and saved to .env the moment it is submitted.
    const secret = "gsk_e2e_secret_key_1234567890";
    await page.getByLabel("KUMQUAT_PROVIDER_GROQ_API_KEY value").fill(secret);
    await page.getByLabel("KUMQUAT_PROVIDER_GROQ_API_KEY value").press("Enter");
    await expect(page.getByLabel("KUMQUAT_PROVIDER_GROQ_API_KEY value")).toHaveValue("");

    // Provider settings are kept with Save changes; the key is already in .env and is never echoed back.
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("All settings saved")).toBeVisible();
    const saved = await (await request.get("/api/settings")).json();
    expect(saved.providerKeys.custom.groq).toBe(true);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    expect(saved.settings.models.scriptProvider).toBe("custom");
    expect(saved.settings.models.customProviderId).toBe("groq");
    expect(saved.settings.models.customProviders[0]).toMatchObject({ id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", inputPerMTokUsd: 0.59, outputPerMTokUsd: 0.79 });
    expect(saved.settings.models.localModel).toEqual({ baseUrl: "http://127.0.0.1:1234/v1", model: "llama3.2:3b" });
    expect(JSON.stringify(saved)).not.toContain(secret);
    expect(discoverRequests).toBe(1);
  } finally {
    await page.unroute("**/api/settings/writing/models");
    await request.put("/api/settings/keys", { data: { KUMQUAT_PROVIDER_GROQ_API_KEY: null, KUMQUAT_LOCAL_API_KEY: null } });
    await request.put("/api/settings", { data: before.settings });
  }
});

test("settings: sticky save bar and unsaved-changes dialog protect edits", async ({ page }) => {
  await page.goto("/settings");
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(page.getByText("All settings saved")).toBeVisible();
  await expect(save).toBeVisible();
  await expect(save).toBeDisabled();

  // The save bar stays in the viewport even after scrolling to the bottom of the long form.
  await page.getByLabel("Default captions").scrollIntoViewIfNeeded();
  await expect(save).toBeVisible();
  const box = await save.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThan(400);
  expect(box!.y + box!.height).toBeLessThanOrEqual(800);

  await page.getByLabel("Max spend per video").fill("4");
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();
  await expect(save).toBeEnabled();

  // Clicking a sidebar link must ask what happens to the draft.
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Save your changes?" })).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);

  // Stay: dialog closes, draft stays dirty and we are still on Settings.
  await page.getByRole("button", { name: "Stay on page" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

  // Leave again and discard: navigation happens and the change was not saved.
  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await page.goto("/settings");
  await expect(page.getByLabel("Max spend per video")).toHaveValue("3");
});

test("settings: Save & leave persists the draft before navigating", async ({ page, request }) => {
  const before = await (await request.get("/api/settings")).json();
  await page.goto("/settings");
  await page.getByLabel("Max spend per video").fill("4");
  await page.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("heading", { name: "Save your changes?" })).toBeVisible();
  await page.getByRole("button", { name: "Save & leave" }).click();
  await expect(page).toHaveURL(/\/templates$/);
  const saved = await (await request.get("/api/settings")).json();
  expect(saved.settings.limits.maxSpendPerVideoUsd).toBe(4);
  // Restore the isolated test data for later tests.
  await request.put("/api/settings", { data: before.settings });
});

test("trend radar: explains BYOK setup, uses the affiliate link and keeps research locked without a token", async ({ page }) => {
  await page.goto("/trends");
  await expect(page.getByRole("heading", { name: "Trend Radar", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Connect treg\.to/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Get a treg token/ })).toHaveAttribute("href", "https://go.treg.to/arda");
  await expect(page.getByText(/affiliate link/).first()).toBeVisible();
  await expect(page.getByLabel("Niche or topic")).toBeVisible();
  await expect(page.getByRole("button", { name: /Research trends/ })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Report history" })).toBeVisible();
  await expect(page.getByText("0 saved")).toBeVisible();
  await expect(page.getByText(/No report yet/)).toBeVisible();
});

test("batch CSV preview shows per-row cost and refuses unsupported modes", async ({ page }) => {
  await page.goto("/new/batch");
  // Per-row demo=false keeps the preview in live mode (so the illustration-model gate appears)
  // while the page-level DEMO switch stays on, keeping the voice picker offline for tests.
  await page.getByRole("textbox", { name: "CSV" }).fill(
    'title,mode,source_or_text,language,style,duration_seconds,demo\n"One",script,"In the 1450s a goldsmith in Mainz built a machine that copied words faster than any scribe.",en,sketchy-halftone,30,false\nTwo,document,report.pdf,en,minimal-illustrated,45,false\n',
  );
  await expect(page.getByText(/Mode “document” needs a file upload/)).toBeVisible();
  // The title cell may also carry a warning (for example "No voice" in a fresh data folder).
  await expect(page.getByRole("cell", { name: /^One\b/ })).toBeVisible();
  await expect(page.getByText(/estimated, not billed/)).toBeVisible();
  // language and voice are confirmed per group; Start stays locked until they are
  await expect(page.getByRole("region", { name: "Confirm languages and voices" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Start batch/ })).toBeDisabled();
  await expect(page.getByText(/Start is locked until every group has its language confirmed/)).toBeVisible();
  await page.getByRole("switch", { name: "Confirm English content" }).click();
  await page.getByRole("radiogroup", { name: "Narration voice" }).getByRole("radio").first().click();
  await page.getByRole("button", { name: /^Use this voice/ }).click();
  // live rows also need an explicit illustration model
  await expect(page.getByRole("button", { name: /Start batch/ })).toBeDisabled();
  await expect(page.getByText(/Start is locked until a model is chosen/)).toBeVisible();
  await page.getByRole("radiogroup", { name: "Illustration model" }).getByRole("radio", { name: /Recraft V4.1 Flash/ }).click();
  await expect(page.getByRole("button", { name: /Start batch/ })).toBeEnabled();
});

test.describe("full generation", () => {
  test.skip(!process.env.E2E_GENERATE, "set E2E_GENERATE=1 to run the ~3 minute DEMO render");
  test("DEMO generation renders, validates and exposes downloads", async ({ page }) => {
    test.setTimeout(600_000);
    await createStoryboardViaWizard(page);
    await page.getByRole("button", { name: /Review cost & generate/ }).click();
    await page.getByRole("button", { name: "Approve & generate" }).last().click();
    await expect(page.getByRole("status")).toBeVisible();
    await expect(page.getByText("Complete", { exact: true }).first()).toBeVisible({ timeout: 540_000 });
    await expect(page.getByRole("button", { name: "Download MP4" })).toBeEnabled();
    await page.getByRole("tab", { name: "Pipeline" }).click();
    await expect(page.getByText("All checks passed")).toBeVisible();
  });
  test("audio mode: an uploaded MP3 renders without any synthetic narration", async ({ page }) => {
    test.skip(process.platform !== "darwin", "uses the macOS say command to make a speech sample");
    test.setTimeout(600_000);
    const aiff = path.join(os.tmpdir(), `ff-say-${process.pid}.aiff`);
    const mp3 = path.join(os.tmpdir(), `ff-say-${process.pid}.mp3`);
    const words = "The press made books cheaper. Ideas travelled faster than armies. Readers began to judge arguments for themselves.";
    execFileSync("/usr/bin/say", ["-v", "Samantha", "-o", aiff, words]);
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", aiff, "-codec:a", "libmp3lame", "-q:a", "4", mp3]);
    await page.goto("/new");
    await page.getByRole("button", { name: /Audio to Video/ }).click();
    await page.locator('input[type="file"]').first().setInputFiles(mp3);
    await expect(page.getByText(/video length will follow this audio/)).toBeVisible();
    await page.getByRole("textbox", { name: "Transcript" }).fill(words);
    await toSettings(page, { voice: false });
    await page.getByRole("button", { name: /Approve script & build storyboard/ }).click();
    await page.getByRole("button", { name: /Open storyboard editor/ }).click();
    await page.getByRole("button", { name: /Review cost & generate/ }).click();
    await page.getByRole("button", { name: "Approve & generate" }).last().click();
    await expect(page.getByText("Complete", { exact: true }).first()).toBeVisible({ timeout: 540_000 });
    const id = page.url().split("/projects/")[1];
    const b = (await (await page.request.get(`/api/projects/${id}`)).json()) as { project: { audio: { provider: string; userSupplied: boolean; durationMs: number }; render: { validation: { ok: boolean } } } };
    expect(b.project.audio.userSupplied).toBe(true);
    expect(b.project.audio.provider).toBe("user-supplied");
    expect(b.project.render.validation.ok).toBe(true);
    fs.rmSync(aiff, { force: true });
    fs.rmSync(mp3, { force: true });
  });

});
