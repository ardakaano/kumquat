import { z } from "zod";
import { body, handle, json } from "@/lib/api";
import { getOnboarding, setOnboarding } from "@/lib/db/repo";

export const GET = handle(async () => json({ onboarding: getOnboarding() }));

const Body = z.object({ completed: z.boolean().default(true) });

export const POST = handle(async (req) => json({ onboarding: setOnboarding(await body(req, Body)) }));
