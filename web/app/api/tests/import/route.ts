import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { userClient } from "@/lib/supabase";
import { MAX_TEST_FILE_BYTES, readTestFile, TEST_FILE_ERRORS } from "@/lib/test-file";

/** A private draft from the file of a colleague, which is the request body as it is. */
export async function POST(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  if (Number(request.headers.get("content-length")) > MAX_TEST_FILE_BYTES) return jsonError(TEST_FILE_ERRORS.size, 413);
  const file = readTestFile(await request.text().catch(() => ""));
  if ("problem" in file) return jsonError(TEST_FILE_ERRORS[file.problem], file.problem === "size" ? 413 : 400);
  const { title, topic, language, grade_level, variants } = file.test;
  const { data, error } = await userClient(actor.accessToken).from("web_tests")
    .insert({ owner_id: actor.id, title, topic, language, grade_level, variants, status: "draft" }).select("id").single();
  if (error || !data) {
    console.error("Test import failed", { code: error?.code || "unknown" });
    return jsonError("Could not create the test from the file.", 503);
  }
  return Response.json({ id: data.id });
}
