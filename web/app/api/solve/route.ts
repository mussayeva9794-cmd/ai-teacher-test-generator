import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { groqErrorResponse, solveProblem, type GenerateInput } from "@/lib/groq";
import { quotaErrorResponse, releaseGenerationWindow, reserveGenerationWindow } from "@/lib/generation-quota";
import { userClient } from "@/lib/supabase";
import { adminClient } from "@/lib/supabase-admin";

export const maxDuration = 120;
const LANGUAGES = ["russian", "kazakh", "english"] as const;

/**
 * Solve one problem for a teacher. Teachers only: a student could use it during
 * a test, and the shared hourly quota keeps the cost bounded.
 */
export async function POST(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  let body: { problem?: unknown; language?: unknown };
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const problem = typeof body.problem === "string" ? body.problem.trim() : "";
  if (!problem || problem.length > 2000) return jsonError("Enter the problem (up to 2000 characters).");
  const language = (LANGUAGES as readonly unknown[]).includes(body.language) ? body.language as GenerateInput["language"] : "russian";

  const reservation = await reserveGenerationWindow(userClient(actor.accessToken), "light");
  if (reservation.status !== "allowed") return quotaErrorResponse(reservation);
  try {
    return Response.json(await solveProblem(problem, language));
  } catch (cause) {
    await releaseGenerationWindow(adminClient, actor.id, reservation.window, reservation.kind);
    console.error("Problem solving failed", { reason: (cause as { reason?: string }).reason ?? "upstream" });
    return groqErrorResponse(cause);
  }
}
