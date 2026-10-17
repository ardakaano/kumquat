import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { KEY_NAMES } from "@/lib/envfile";
import { getSettings } from "@/lib/db/repo";
import { testKey } from "@/lib/keytest";

export const POST = handle(async (req) => {
  const { name } = await body(req, z.object({ name: z.enum(KEY_NAMES) }));
  return json(await testKey(name, getSettings()));
});
