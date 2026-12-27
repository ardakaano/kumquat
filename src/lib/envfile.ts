import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { ROOT_DIR } from "./paths";

export const KEY_NAMES = ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "FAL_KEY", "ELEVENLABS_API_KEY", "TREG_TOKEN"] as const;
export type KeyName = (typeof KEY_NAMES)[number];

export function envFilePath() {
  return process.env.KUMQUAT_ENV_FILE ? path.resolve(process.env.KUMQUAT_ENV_FILE) : path.resolve(/*turbopackIgnore: true*/ ROOT_DIR, ".env");
}

/** Provider keys are plain tokens. Anything else (spaces, quotes, newlines, #) would corrupt the .env file. */
export function validateKeyValue(name: string, raw: string): string {
  const v = raw.trim();
  if (!/^[A-Za-z0-9._:\-+/=]{8,400}$/.test(v)) {
    throw new Error(`${name} looks wrong: use the key exactly as the provider shows it (8 to 400 characters, no spaces or quotes).`);
  }
  return v;
}

export function readEnvKeys(file = envFilePath()): Partial<Record<KeyName, string>> {
  try {
    const parsed = parseEnv(fs.readFileSync(file, "utf8"));
    const out: Partial<Record<KeyName, string>> = {};
    for (const k of KEY_NAMES) if (parsed[k]) out[k] = parsed[k];
    return out;
  } catch {
    return {};
  }
}

/** Sets (string) or clears (null) keys in .env, keeping every other line, and applies them to this process now. */
export function updateEnvValues<K extends string>(updates: Partial<Record<K, string | null>>, file = envFilePath()) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    text = "";
  }
  for (const [name, value] of Object.entries(updates) as [string, string | null | undefined][]) {
    if (value === undefined) continue;
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`Invalid environment variable name: ${name}`);
    const line = `${name}=${value ?? ""}`;
    const re = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, "m");
    text = re.test(text) ? text.replace(re, line) : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
    if (value) process.env[name] = value;
    else delete process.env[name];
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
  fs.chmodSync(file, 0o600);
}

/** Provider keys only. Kept as the narrow entry point used by the API-keys settings route. */
export function updateEnvKeys(updates: Partial<Record<KeyName, string | null>>, file = envFilePath()) {
  updateEnvValues(updates, file);
}
