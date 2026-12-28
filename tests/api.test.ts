import { describe, expect, it, vi } from "vitest";
import { SAMPLE_SCRIPTS } from "@/shared/samples";
import { wordTokens } from "@/shared/script";

const sample = SAMPLE_SCRIPTS[0];

const call = (url: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000${url}`, {
    method,
    headers: { host: "localhost:3000", ...(body !== undefined && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const j = async (r: Response) => (await r.json()) as Record<string, any>;

async function routes() {
  return {
    projects: await import("@/app/api/projects/route"),
    one: await import("@/app/api/projects/[id]/route"),
    actions: await import("@/app/api/projects/[id]/actions/route"),
    scenes: await import("@/app/api/projects/[id]/scenes/route"),
    scene: await import("@/app/api/projects/[id]/scenes/[sceneId]/route"),
    media: await import("@/app/api/projects/[id]/media/[assetId]/route"),
    exp: await import("@/app/api/projects/[id]/export/[kind]/route"),
    imp: await import("@/app/api/projects/[id]/import/route"),
    settings: await import("@/app/api/settings/route"),
    onboarding: await import("@/app/api/onboarding/route"),
    health: await import("@/app/api/health/route"),
  };
}

const CONFIRMED = { languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Samantha" };

async function created(demo = true, options: Record<string, unknown> | undefined = CONFIRMED) {
  const r = await routes();
  const res = await r.projects.POST(call("/api/projects", "POST", { mode: "script", language: "en", style: "sketchy-halftone", format: "9:16", targetSeconds: 45, demo, scriptText: sample.script, options }));
  expect(res.status).toBe(201);
  const b = await j(res);
  return { r, id: b.project.id as string, bundle: b };
}

describe("API", () => {
  it("creates, lists and fetches a project bundle", async () => {
    const { r, id } = await created();
    const list = await j(await r.projects.GET(call("/api/projects?q=printing")));
    expect(list.projects.some((p: { id: string }) => p.id === id)).toBe(true);
    const b = await j(await r.one.GET(call(`/api/projects/${id}`), ctx({ id })));
    expect(b.project.status).toBe("script_ready");
    expect(b.scenes).toEqual([]);
    expect(b.nextAction.id).toBe("approve_script");
  });

  it("validates input with a readable 400", async () => {
    const r = await routes();
    const res = await r.projects.POST(call("/api/projects", "POST", { mode: "nope" }));
    expect(res.status).toBe(400);
    expect((await j(res)).error).toMatch(/mode/);
  });

  it("only answers on localhost", async () => {
    const r = await routes();
    const res = await r.projects.GET(call("/api/projects", "GET", undefined, { host: "evil.example.com" }));
    expect(res.status).toBe(403);
    expect((await r.health.GET(call("/api/health", "GET", undefined, { host: "192.168.1.5:3000" }))).status).toBe(403);
  });

  it("approve_script builds a verbatim storyboard; locked edits and reorders are refused until unlocked", async () => {
    const { r, id } = await created();
    const built = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" }), ctx({ id })));
    expect(built.scenes.length).toBeGreaterThanOrEqual(7);
    expect(built.verbatim.ok).toBe(true);
    expect(built.project.status).toBe("storyboard_ready");

    const locked = await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { scriptText: "different" }), ctx({ id }));
    expect(locked.status).toBe(409);
    expect((await j(locked)).code).toBe("script_locked");

    const order = built.scenes.map((s: { id: string }) => s.id).reverse();
    const refused = await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "reorder", order }), ctx({ id }));
    expect(refused.status).toBe(409);
    const ok = await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "reorder", order, unlockScript: true }), ctx({ id }));
    expect(ok.status).toBe(200);
    const after = await j(ok);
    expect(after.project.keepScript).toBe(false);
    expect(after.scenes.map((s: { id: string }) => s.id)).toEqual(order);
    expect(wordTokens(after.project.scriptText).length).toBe(wordTokens(sample.script).length);
  });

  it("splits and merges scenes without changing a word", async () => {
    const { r, id } = await created();
    const built = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" }), ctx({ id })));
    const target = built.scenes.find((s: { text: string }) => s.text.split(/\s+/).length > 8);
    const mid = target.text.indexOf(" ", Math.floor(target.text.length / 2));
    const split = await j(await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "split", sceneId: target.id, charOffset: mid }), ctx({ id })));
    expect(split.scenes.length).toBe(built.scenes.length + 1);
    expect(split.verbatim.ok).toBe(true);
    const merged = await j(await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "merge", sceneId: target.id }), ctx({ id })));
    expect(merged.scenes.length).toBe(built.scenes.length);
    expect(merged.verbatim.ok).toBe(true);
    const inside = await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "split", sceneId: target.id, charOffset: 1 }), ctx({ id }));
    expect(inside.status).toBe(400);
    expect((await j(inside)).code).toBe("split_inside_word");
    const tagged = built.scenes.find((s: { text: string }) => s.text.startsWith("[pause]"));
    const insideTag = await r.scenes.POST(call(`/api/projects/${id}/scenes`, "POST", { op: "split", sceneId: tagged.id, charOffset: 4 }), ctx({ id }));
    expect(insideTag.status).toBe(400);
  });

  it("editing a scene's visual prompt marks only that scene stale", async () => {
    const { r, id } = await created();
    const built = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" }), ctx({ id })));
    const s0 = built.scenes[0];
    const out = await j(await r.scene.PATCH(call(`/api/projects/${id}/scenes/${s0.id}`, "PATCH", { visualPrompt: "A lighthouse at dusk" }), ctx({ id, sceneId: s0.id })));
    expect(out.scenes[0].visualPrompt).toBe("A lighthouse at dusk");
    expect(out.scenes[1].visualPrompt).toBe(built.scenes[1].visualPrompt);
  });

  it("generation needs a maximum spend and the right keys unless DEMO", async () => {
    const noVoice = await created(false, { languageConfirmed: true, voiceConfirmed: false });
    await noVoice.r.actions.POST(call(`/api/projects/${noVoice.id}/actions`, "POST", { action: "approve_script" }), ctx({ id: noVoice.id }));
    const both = await noVoice.r.actions.POST(call(`/api/projects/${noVoice.id}/actions`, "POST", { action: "generate", maxSpendCents: 500 }), ctx({ id: noVoice.id }));
    expect(both.status).toBe(400);
    const bothBody = await j(both);
    expect(bothBody.code).toBe("blocked");
    expect(bothBody.error).toMatch(/voice/i);
    expect(bothBody.error).toMatch(/FAL_KEY/);

    const live = await created(false, { ...CONFIRMED, voiceId: "voice123" });
    await live.r.actions.POST(call(`/api/projects/${live.id}/actions`, "POST", { action: "approve_script" }), ctx({ id: live.id }));
    const plan = await j(await live.r.actions.POST(call(`/api/projects/${live.id}/actions`, "POST", { action: "plan_generation" }), ctx({ id: live.id })));
    expect(plan.missingKeys).toEqual(expect.arrayContaining(["FAL_KEY", "ELEVENLABS_API_KEY"]));
    expect(plan.estimate.totalUsd).toBeGreaterThan(0);
    const blocked = await live.r.actions.POST(call(`/api/projects/${live.id}/actions`, "POST", { action: "generate", maxSpendCents: 500 }), ctx({ id: live.id }));
    expect(blocked.status).toBe(400);
    expect((await j(blocked)).code).toBe("missing_key");

    const demo = await created(true);
    await demo.r.actions.POST(call(`/api/projects/${demo.id}/actions`, "POST", { action: "approve_script" }), ctx({ id: demo.id }));
    const started = await demo.r.actions.POST(call(`/api/projects/${demo.id}/actions`, "POST", { action: "generate" }), ctx({ id: demo.id }));
    expect(started.status).toBe(202);
    const again = await demo.r.actions.POST(call(`/api/projects/${demo.id}/actions`, "POST", { action: "generate" }), ctx({ id: demo.id }));
    expect(again.status).toBe(409);
    const cancelled = await j(await demo.r.actions.POST(call(`/api/projects/${demo.id}/actions`, "POST", { action: "cancel" }), ctx({ id: demo.id })));
    expect(cancelled.activeJob).toBeNull();
  });

  it("an unconfirmed language and voice block generation, even in DEMO, with a clear message", async () => {
    const { r, id } = await created(true, {});
    await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" }), ctx({ id }));
    const plan = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "plan_generation" }), ctx({ id })));
    expect(plan.needsConfirmation).toEqual({ language: true, voice: true });
    const res = await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "generate" }), ctx({ id }));
    expect(res.status).toBe(400);
    const body = await j(res);
    expect(body.code).toBe("blocked");
    expect(body.error).toMatch(/language/i);
    expect(body.error).toMatch(/voice/i);
    const ok = await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { languageConfirmed: true, voiceConfirmed: true, voiceId: "demo:Samantha", voiceLabel: "Samantha" } }), ctx({ id }));
    expect(ok.status).toBe(200);
    expect((await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "generate" }), ctx({ id }))).status).toBe(202);
    await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "cancel" }), ctx({ id }));
  });

  it("lists image models with a real per-image price and flags assumptions", async () => {
    const route = await import("@/app/api/image-models/route");
    const body = await j(await route.GET(call("/api/image-models")));
    const byId = Object.fromEntries(body.models.map((m: { id: string }) => [m.id, m]));
    expect(byId["recraft/v4.1/flash/text-to-image"]).toMatchObject({ unit: "image", perImageUsd: 0.007 });
    expect(byId["fal-ai/flux/dev"].perImageUsd).toBeCloseTo(0.059, 3);
    expect(byId["fal-ai/flux/schnell"].perImageUsd).toBeLessThan(0.01);
    expect(byId["openai/gpt-image-2"]).toMatchObject({ unit: "usage", live: false });
    expect(body.models.every((m: { perImageUsd: number }) => m.perImageUsd > 0)).toBe(true);
  });

  it("patching one option never resets the others (voice, confirmations, music, title card, model)", async () => {
    const { r, id } = await created(false, { ...CONFIRMED, voiceId: "voice123", voiceLabel: "Test voice", hookTitle: true, music: { enabled: true, assetId: null }, imageModel: "fal-ai/flux/dev", animatedScenes: 2, maxSpendCents: 150 });
    for (const patch of [{ captionStyle: "word" }, { hookTitle: false }, { music: { enabled: false } }, { imageModel: "fal-ai/nano-banana-2" }]) {
      const b = await j(await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: patch }), ctx({ id })));
      expect(b.project.options).toMatchObject({ voiceId: "voice123", voiceLabel: "Test voice", languageConfirmed: true, voiceConfirmed: true, animatedScenes: 2, maxSpendCents: 150 });
    }
    const end = await j(await r.one.GET(call(`/api/projects/${id}`), ctx({ id })));
    expect(end.project.options).toMatchObject({ captionStyle: "word", hookTitle: false, music: { enabled: false, assetId: null }, imageModel: "fal-ai/nano-banana-2" });
  });

  it("the illustration model is stored per project and drives its price and estimate", async () => {
    const { r, id, bundle } = await created(false, { ...CONFIRMED, voiceId: "voice123", imageModel: "recraft/v4.1/flash/text-to-image" });
    expect(bundle.project.options.imageModel).toBe("recraft/v4.1/flash/text-to-image");
    expect(bundle.settings).toMatchObject({ imageModel: "recraft/v4.1/flash/text-to-image", imageUsd: 0.007 });
    await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "approve_script" }), ctx({ id }));
    const cheap = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "plan_generation" }), ctx({ id })));
    const switched = await j(await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { imageModel: "fal-ai/nano-banana-2" } }), ctx({ id })));
    expect(switched.settings).toMatchObject({ imageModel: "fal-ai/nano-banana-2", imageUsd: 0.08 });
    expect(switched.project.options.voiceId).toBe("voice123");
    const dear = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "plan_generation" }), ctx({ id })));
    const line = (plan: unknown) => (plan as { estimate: { lines: { id: string; unitPriceUsd: number; label: string }[] } }).estimate.lines.find((l) => l.id === "images")!;
    expect(line(cheap).unitPriceUsd).toBe(0.007);
    expect(line(dear).unitPriceUsd).toBe(0.08);
    expect(line(dear).label).toContain("nano-banana-2");
    expect(dear.estimate.totalUsd).toBeGreaterThan(cheap.estimate.totalUsd);
    const blank = await j(await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { imageModel: "" } }), ctx({ id })));
    expect(blank.settings.imageModel).toBe(blank.settings.defaultImageModel);
  });

  it("style library API: list, add with readable errors, refuse deleting a style in use", async () => {
    const list = await import("@/app/api/styles/route");
    const one = await import("@/app/api/styles/[id]/route");
    const imp = await import("@/app/api/styles/import/route");
    const body = await j(await list.GET(call("/api/styles")));
    expect(body.styles.slice(0, 4).map((s: { id: string }) => s.id)).toEqual(["sketchy-halftone", "risograph-editorial", "vintage-engraving", "minimal-illustrated"]);
    expect(body.ai).toMatchObject({ available: false });

    const bad = await list.POST(call("/api/styles", "POST", { style: { name: "Bad", palette: { ink: "black" } } }));
    expect(bad.status).toBe(400);
    expect((await j(bad)).error).toMatch(/prompt: prompt is required[\s\S]*palette\.ink: use a hex colour/);

    const name = `Api Style ${Math.random().toString(36).slice(2, 6)}`;
    const made = await list.POST(call("/api/styles", "POST", { style: { name, prompt: "charcoal drawing on toned paper, smudged shadows" }, source: "text" }));
    expect(made.status).toBe(201);
    const { style } = await j(made);
    const r = await routes();
    const p = await r.projects.POST(call("/api/projects", "POST", { mode: "script", language: "en", style: style.id, format: "9:16", targetSeconds: 45, demo: true, scriptText: sample.script, options: CONFIRMED }));
    expect(p.status).toBe(201);
    const pid = (await j(p)).project.id;
    const del = await one.DELETE(call(`/api/styles/${style.id}`, "DELETE"), ctx({ id: style.id }));
    expect(del.status).toBe(409);
    expect((await j(del)).code).toBe("style_in_use");
    const unknown = await r.projects.POST(call("/api/projects", "POST", { mode: "script", language: "en", style: "made-up-style", format: "9:16", targetSeconds: 45, demo: true, scriptText: sample.script }));
    expect(unknown.status).toBe(400);
    expect((await j(unknown)).error).toMatch(/Unknown style/);
    await r.one.DELETE(call(`/api/projects/${pid}`, "DELETE"), ctx({ id: pid }));
    expect((await one.DELETE(call(`/api/styles/${style.id}`, "DELETE"), ctx({ id: style.id }))).status).toBe(200);
    const notJson = await imp.POST(call("/api/styles/import", "POST", { text: "a dreamy watercolour look" }));
    expect((await j(notJson)).error).toMatch(/not JSON/);
  });

  it("the caption look is saved per project and never touches other options", async () => {
    const { r, id } = await created(true, { ...CONFIRMED, hookTitle: true });
    const look = { font: "montserrat", textCase: "upper", background: "none", effect: "outline", outlineColor: "#101010", size: "l", color: "#FFFFFF" };
    const b = await j(await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { captionLook: look } }), ctx({ id })));
    expect(b.project.options.captionLook).toEqual(look);
    expect(b.project.options).toMatchObject({ hookTitle: true, voiceConfirmed: true, voiceId: "demo:Samantha" });
    const bad = await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { captionLook: { font: "comic-sans" } } }), ctx({ id }));
    expect(bad.status).toBe(400);
    const reset = await j(await r.one.PATCH(call(`/api/projects/${id}`, "PATCH", { options: { captionLook: {} } }), ctx({ id })));
    expect(reset.project.options.captionLook).toEqual({});
  });

  it("serves media only for assets that belong to the project, and never documents", async () => {
    const a = await created();
    const b = await created();
    const repo = await import("@/lib/db/repo");
    const paths = await import("@/lib/paths");
    const fs = await import("node:fs");
    paths.ensureProjectDirs(a.id);
    fs.writeFileSync(paths.safeProjectPath(a.id, "images/x.png"), Buffer.from([137, 80, 78, 71]));
    fs.writeFileSync(paths.safeProjectPath(a.id, "uploads/secret.txt"), "private");
    const img = repo.addAsset({ projectId: a.id, kind: "image", relPath: "images/x.png", mime: "image/png", bytes: 4 });
    const doc = repo.addAsset({ projectId: a.id, kind: "document", relPath: "uploads/secret.txt", mime: "text/plain", bytes: 7 });
    expect((await a.r.media.GET(call(`/api/projects/${a.id}/media/${img.id}`), ctx({ id: a.id, assetId: img.id }))).status).toBe(200);
    expect((await a.r.media.GET(call(`/api/projects/${b.id}/media/${img.id}`), ctx({ id: b.id, assetId: img.id }))).status).toBe(404);
    expect((await a.r.media.GET(call(`/api/projects/${a.id}/media/${doc.id}`), ctx({ id: a.id, assetId: doc.id }))).status).toBe(404);
    const ranged = await a.r.media.GET(call(`/api/projects/${a.id}/media/${img.id}`, "GET", undefined, { range: "bytes=1-2" }), ctx({ id: a.id, assetId: img.id }));
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 1-2/4");
    const traversal = repo.addAsset({ projectId: a.id, kind: "image", relPath: "../../etc/passwd", mime: "image/png", bytes: 1 });
    const res = await a.r.media.GET(call(`/api/projects/${a.id}/media/${traversal.id}`), ctx({ id: a.id, assetId: traversal.id }));
    expect(res.status).toBe(500);
  });

  it("rejects unknown export kinds and exports before any render", async () => {
    const { r, id } = await created();
    expect((await r.exp.GET(call(`/api/projects/${id}/export/exe`), ctx({ id, kind: "exe" }))).status).toBe(400);
    expect((await r.exp.GET(call(`/api/projects/${id}/export/mp4`), ctx({ id, kind: "mp4" }))).status).toBe(404);
  });

  it("settings round-trip, never expose key values, and reject invalid values", async () => {
    const r = await routes();
    process.env.ANTHROPIC_API_KEY = "sk-ant-should-never-leak-0123456789";
    const got = await r.settings.GET(call("/api/settings"));
    const text = await got.text();
    expect(text).not.toContain("should-never-leak");
    const data = JSON.parse(text);
    expect(data.keys.anthropic).toBe(true);
    expect(data.settings.models.voice).toBe("eleven_v4");
    expect(data.settings.models.transcription).toBe("scribe_v2");
    data.settings.limits.maxSpendPerVideoUsd = 7;
    const put = await j(await r.settings.PUT(call("/api/settings", "PUT", data.settings)));
    expect(put.settings.limits.maxSpendPerVideoUsd).toBe(7);
    const bad = await r.settings.PUT(call("/api/settings", "PUT", { ...data.settings, output: { ...data.settings.output, crf: 99 } }));
    expect(bad.status).toBe(400);
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("keys are saved to .env, used immediately, validated, and never echoed back (write-only)", async () => {
    const r = await routes();
    const keysRoute = await import("@/app/api/settings/keys/route");
    const envfile = await import("@/lib/envfile");
    const fs = await import("node:fs");
    const secret = "sk-ant-api03-SECRETSECRETSECRET1234";
    const res = await keysRoute.PUT(call("/api/settings/keys", "PUT", { ANTHROPIC_API_KEY: secret, FAL_KEY: "abc123:def456789" }));
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain("SECRETSECRET");
    expect(JSON.parse(text).keys).toMatchObject({ anthropic: true, fal: true, elevenlabs: false });
    expect(process.env.ANTHROPIC_API_KEY).toBe(secret);
    const file = fs.readFileSync(envfile.envFilePath(), "utf8");
    expect(file).toContain(`ANTHROPIC_API_KEY=${secret}`);
    expect(fs.statSync(envfile.envFilePath()).mode & 0o777).toBe(0o600);
    const after = await (await r.settings.GET(call("/api/settings"))).text();
    expect(after).not.toContain("SECRETSECRET");
    const bad = await keysRoute.PUT(call("/api/settings/keys", "PUT", { ELEVENLABS_API_KEY: 'has spaces "and quotes"' }));
    expect(bad.status).toBe(400);
    expect((await j(bad)).code).toBe("invalid_key");
    expect(fs.readFileSync(envfile.envFilePath(), "utf8")).not.toContain("spaces");
    const removed = await keysRoute.PUT(call("/api/settings/keys", "PUT", { ANTHROPIC_API_KEY: null }));
    expect((await j(removed)).keys.anthropic).toBe(false);
    expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(fs.readFileSync(envfile.envFilePath(), "utf8")).toMatch(/^ANTHROPIC_API_KEY=$/m);
    expect(fs.readFileSync(envfile.envFilePath(), "utf8")).toContain("FAL_KEY=abc123:def456789");
    await keysRoute.PUT(call("/api/settings/keys", "PUT", { FAL_KEY: null }));
  });

  it("the free key test reports what the provider said, without leaking the key", async () => {
    const { testKey } = await import("@/lib/keytest");
    const { DEFAULT_SETTINGS } = await import("@/shared/types");
    process.env.ELEVENLABS_API_KEY = "xi_TESTKEY_should_not_leak_1234567890";
    process.env.ANTHROPIC_API_KEY = "sk-ant-TESTKEY-should-not-leak-1234567890";
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const eleven = (models: unknown[], sub?: unknown) => (async (url: string | URL | Request) => (String(url).endsWith("/v1/models") ? ok(models) : sub ? ok(sub) : ok({}, 404))) as unknown as typeof fetch;
    const good = await testKey("ELEVENLABS_API_KEY", DEFAULT_SETTINGS, eleven([{ model_id: "eleven_v4", can_do_text_to_speech: true }], { tier: "creator", character_count: 1200, character_limit: 100000 }));
    expect(good.ok).toBe(true);
    expect(good.detail).toMatch(/eleven_v4 is available/);
    expect(good.detail).toMatch(/1,200 of 100,000/);
    const missing = await testKey("ELEVENLABS_API_KEY", DEFAULT_SETTINGS, eleven([{ model_id: "eleven_v3", can_do_text_to_speech: true }]));
    expect(missing.ok).toBe(false);
    expect(missing.detail).toMatch(/eleven_v4.*not on your account/);
    expect(missing.detail).toMatch(/eleven_v3/);
    const rejected = await testKey("ELEVENLABS_API_KEY", DEFAULT_SETTINGS, (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch);
    expect(rejected).toMatchObject({ ok: false });
    expect((await testKey("ANTHROPIC_API_KEY", DEFAULT_SETTINGS, (async () => ok({ id: "claude-sonnet-5-5" })) as unknown as typeof fetch)).ok).toBe(true);
    const noModel = await testKey("ANTHROPIC_API_KEY", DEFAULT_SETTINGS, (async () => ok({ error: {} }, 404)) as unknown as typeof fetch);
    expect(noModel.ok).toBe(false);
    expect(noModel.detail).toMatch(/not found/);
    const net = await testKey("ANTHROPIC_API_KEY", DEFAULT_SETTINGS, (async () => { throw new Error("connect failed for sk-ant-TESTKEY-should-not-leak-1234567890"); }) as unknown as typeof fetch);
    expect(JSON.stringify([good, missing, rejected, noModel, net])).not.toContain("should-not-leak");
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("onboarding: starts incomplete, persists completion and resets, local-only", async () => {
    const r = await routes();
    const reset = await j(await r.onboarding.POST(call("/api/onboarding", "POST", { completed: false })));
    expect(reset.onboarding).toEqual({ completed: false, completedAt: null });
    expect((await j(await r.onboarding.GET(call("/api/onboarding")))).onboarding).toEqual({ completed: false, completedAt: null });

    // An empty body means "completed", which is what the setup wizard sends.
    const done = await j(await r.onboarding.POST(call("/api/onboarding", "POST", {})));
    expect(done.onboarding.completed).toBe(true);
    expect(typeof done.onboarding.completedAt).toBe("number");
    expect((await j(await r.onboarding.GET(call("/api/onboarding")))).onboarding.completed).toBe(true);

    expect((await r.onboarding.POST(call("/api/onboarding", "POST", { completed: "yes" }))).status).toBe(400);
    expect((await r.onboarding.GET(call("/api/onboarding", "GET", undefined, { host: "evil.example.com" }))).status).toBe(403);
    expect((await r.onboarding.POST(call("/api/onboarding", "POST", { completed: true }, { origin: "https://evil.example.com" }))).status).toBe(403);

    // Leave the shared test data as a fresh install for later runs.
    await r.onboarding.POST(call("/api/onboarding", "POST", { completed: false }));
  });

  it("saves local and other-provider writing settings, dynamic keys and provider key status", async () => {
    const r = await routes();
    const before = (await j(await r.settings.GET(call("/api/settings")))).settings;
    const custom = [{ id: "my-groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b", inputPerMTokUsd: 0.5, outputPerMTokUsd: 0.8 }];
    const next = {
      ...before,
      models: { ...before.models, scriptProvider: "custom", customProviders: custom, customProviderId: "my-groq", localModel: { baseUrl: "http://127.0.0.1:1234/v1", model: "local-model" } },
    };
    const put = await r.settings.PUT(call("/api/settings", "PUT", next));
    expect(put.status).toBe(200);
    const saved = await j(put);
    expect(saved.settings.models.scriptProvider).toBe("custom");
    expect(saved.settings.models.localModel).toEqual({ baseUrl: "http://127.0.0.1:1234/v1", model: "local-model" });
    expect(saved.providerKeys).toEqual({ local: false, custom: { "my-groq": false } });

    const keysRoute = await import("@/app/api/settings/keys/route");
    const keySecret = "gsk_TEST_dynamic_secret_123";
    const keyRes = await keysRoute.PUT(call("/api/settings/keys", "PUT", { KUMQUAT_PROVIDER_MY_GROQ_API_KEY: keySecret, KUMQUAT_LOCAL_API_KEY: "local-abc" }));
    const keyText = await keyRes.text();
    expect(keyRes.status).toBe(200);
    expect(keyText).not.toContain(keySecret);
    expect(JSON.parse(keyText).providerKeys).toEqual({ local: true, custom: { "my-groq": true } });
    expect(process.env.KUMQUAT_PROVIDER_MY_GROQ_API_KEY).toBe(keySecret);
    const after = await (await r.settings.GET(call("/api/settings"))).text();
    expect(after).not.toContain(keySecret);
    expect(JSON.parse(after).providerKeys.custom["my-groq"]).toBe(true);

    expect((await keysRoute.PUT(call("/api/settings/keys", "PUT", { EVIL_KEY: "x".repeat(20) }))).status).toBe(400);
    const badSettings = { ...next, models: { ...next.models, customProviders: [{ ...custom[0], baseUrl: "ftp://nope" }] } };
    expect((await r.settings.PUT(call("/api/settings", "PUT", badSettings))).status).toBe(400);

    await keysRoute.PUT(call("/api/settings/keys", "PUT", { KUMQUAT_PROVIDER_MY_GROQ_API_KEY: null, KUMQUAT_LOCAL_API_KEY: null }));
    await r.settings.PUT(call("/api/settings", "PUT", before));
  });

  it("discovers models from an OpenAI-compatible server and only sends managed provider keys", async () => {
    const route = await import("@/app/api/settings/writing/models/route");
    process.env.KUMQUAT_PROVIDER_LOCALTEST_API_KEY = "test-secret-12345";
    const seen: { url: string; auth?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        seen.push({ url: String(url), auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
        return new Response(JSON.stringify({ data: [{ id: "qwen2.5:7b" }, { id: "llama3.2:3b" }] }), { status: 200 });
      }),
    );
    try {
      const res = await j(await route.POST(call("/api/settings/writing/models", "POST", { baseUrl: "http://127.0.0.1:11434/v1/", envName: "KUMQUAT_LOCAL_API_KEY" })));
      expect(res).toMatchObject({ ok: true, models: ["llama3.2:3b", "qwen2.5:7b"], baseUrl: "http://127.0.0.1:11434/v1" });
      expect(seen[0]).toEqual({ url: "http://127.0.0.1:11434/v1/models", auth: undefined });

      await route.POST(call("/api/settings/writing/models", "POST", { baseUrl: "http://127.0.0.1:11434/v1", envName: "KUMQUAT_PROVIDER_LOCALTEST_API_KEY" }));
      expect(seen[1].auth).toBe("Bearer test-secret-12345");

      // A server root without /v1 falls back to /v1/models and returns the normalized base URL.
      const root = await j(await route.POST(call("/api/settings/writing/models", "POST", { baseUrl: "http://127.0.0.1:1234" })));
      expect(root).toMatchObject({ ok: true, baseUrl: "http://127.0.0.1:1234/v1" });
      expect(seen.some((s) => s.url === "http://127.0.0.1:1234/v1/models")).toBe(true);

      // Core keys are never sent to arbitrary URLs, and bad URLs are refused with a readable message.
      const refused = await j(await route.POST(call("/api/settings/writing/models", "POST", { baseUrl: "http://127.0.0.1:11434/v1", envName: "OPENROUTER_API_KEY" })));
      expect(refused.ok).toBe(false);
      expect((await j(await route.POST(call("/api/settings/writing/models", "POST", { baseUrl: "ftp://x" })))).ok).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.KUMQUAT_PROVIDER_LOCALTEST_API_KEY;
    }
  });

  it("refuses requests that come from another website", async () => {
    const r = await routes();
    expect((await r.projects.GET(call("/api/projects", "GET", undefined, { origin: "https://evil.example.com" }))).status).toBe(403);
    expect((await r.projects.GET(call("/api/projects", "GET", undefined, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect((await r.projects.GET(call("/api/projects", "GET", undefined, { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).status).toBe(200);
    const keysRoute = await import("@/app/api/settings/keys/route");
    expect((await keysRoute.PUT(call("/api/settings/keys", "PUT", { FAL_KEY: "abcdefgh12345" }, { origin: "https://evil.example.com" }))).status).toBe(403);
    expect(process.env.FAL_KEY).toBeUndefined();
  });

  it("Polish copy refuses to run without Claude instead of faking a rewrite", async () => {
    const { r, id } = await created();
    const res = await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "propose_rewrite", mode: "polish" }), ctx({ id }));
    expect(res.status).toBe(400);
    expect((await j(res)).code).toBe("missing_key");
    const fit = await j(await r.actions.POST(call(`/api/projects/${id}/actions`, "POST", { action: "propose_rewrite", mode: "fit", targetSeconds: 20 }), ctx({ id })));
    expect(fit.provider).toBe("local");
    expect(fit.proposedWords).toBeLessThan(fit.originalWords);
  });
});
