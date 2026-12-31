import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { mistakesTest, readQuestionRefs } from "@/lib/mistakes-test";
import { userClient } from "@/lib/supabase";

// A private draft with chosen questions of one of the teacher's own tests: no links, no results.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  const { id } = await params;
  let body: { questions?: unknown } | null;
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  const refs = readQuestionRefs(body?.questions);
  if (!refs) return jsonError("Invalid request body.");
  const db = userClient(actor.accessToken);
  const { data: source, error: sourceError } = await db.from("web_tests")
    .select("title,topic,language,grade_level,variants").eq("id", id).eq("owner_id", actor.id).maybeSingle();
  if (sourceError) return jsonError("Could not load the test.", 503);
  if (!source) return jsonError("Test not found.", 404);
  const made = mistakesTest(source, refs);
  if (!made) return jsonError("The test has changed. Refresh the page and try again.", 409);
  const { data, error } = await db.from("web_tests").insert({
    owner_id: actor.id, ...made, topic: source.topic,
    language: source.language, grade_level: source.grade_level, status: "draft",
  }).select("id").single();
  if (error || !data) {
    console.error("Mistakes test creation failed", { code: error?.code || "unknown" });
    return jsonError("Could not create the mistakes test.", 503);
  }
  return Response.json({ id: data.id });
}
