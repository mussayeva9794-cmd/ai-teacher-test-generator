import type { SupabaseClient } from "@supabase/supabase-js";

export async function reserveGeneration(db: Pick<SupabaseClient, "rpc">): Promise<"allowed" | "limited" | "unavailable"> {
  try {
    const { data, error } = await db.rpc("consume_web_generation_quota");
    if (error) return "unavailable";
    return data === true ? "allowed" : "limited";
  } catch {
    return "unavailable";
  }
}

export async function releaseGenerationQuota(
  db: Pick<SupabaseClient, "rpc">,
  ownerId: string,
): Promise<"released" | "failed"> {
  try {
    const { error } = await db.rpc("release_web_generation_quota", { p_owner_id: ownerId });
    return error ? "failed" : "released";
  } catch {
    return "failed";
  }
}

/**
 * "generate": writing a whole test, 5 an hour. "light": one question, score
 * suggestions, photo reading or the problem helper, 30 an hour on its own counter.
 */
export type QuotaKind = "generate" | "light";

export type GenerationReservation =
  | { status: "allowed"; window: string; kind: QuotaKind }
  | { status: "limited" | "unavailable"; kind?: QuotaKind };

const RPC = {
  generate: { consume: "consume_web_generation_quota_v2", release: "release_web_generation_quota_v2" },
  light: { consume: "consume_web_light_quota", release: "release_web_light_quota" },
} as const;

async function reserveOn(db: Pick<SupabaseClient, "rpc">, kind: QuotaKind): Promise<GenerationReservation & { missing?: boolean }> {
  try {
    const { data, error } = await db.rpc(RPC[kind].consume);
    // 42883 / PGRST202: the function is not in the database yet.
    if (error) return { status: "unavailable", kind, missing: error.code === "42883" || error.code === "PGRST202" };
    if (data !== null && typeof data !== "string") return { status: "unavailable", kind };
    return data === null ? { status: "limited", kind } : { status: "allowed", window: data, kind };
  } catch {
    return { status: "unavailable", kind };
  }
}

/** Reserve one AI action in the teacher's hourly window; the reservation says which counter it used. */
export async function reserveGenerationWindow(db: Pick<SupabaseClient, "rpc">, kind: QuotaKind = "generate"): Promise<GenerationReservation> {
  const { missing, ...reserved } = await reserveOn(db, kind);
  // Before the light-limit migration is applied, light actions share the test limit.
  if (kind === "light" && missing) {
    const { missing: _gone, ...shared } = await reserveOn(db, "generate");
    return shared;
  }
  return reserved;
}

/** Give a reserved action back when the AI call or the save failed. */
export async function releaseGenerationWindow(admin: () => Pick<SupabaseClient, "rpc">, ownerId: string, window: string, kind: QuotaKind = "generate") {
  try {
    // The admin client is built here so a missing server key is logged, not thrown.
    const { error } = await admin().rpc(RPC[kind].release, { p_owner_id: ownerId, p_window_start: window });
    if (error) console.error("Generation quota release failed", { code: error.code });
  } catch {
    console.error("Generation quota release failed", { code: "server_configuration_error" });
  }
}

/** The error to return when no action could be reserved. */
export function quotaErrorResponse(reservation: Exclude<GenerationReservation, { status: "allowed" }>) {
  if (reservation.status === "limited") {
    return Response.json({ error: reservation.kind === "light"
      ? "AI helper limit reached: 30 requests per hour. Try later."
      : "Generation limit reached: 5 requests per hour. Try later." }, { status: 429 });
  }
  return Response.json({ error: "Generation is temporarily unavailable. Check the database migration." }, { status: 503 });
}
