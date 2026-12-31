import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { userClient } from "@/lib/supabase";
import { isValidVariant } from "@/lib/question-validation";
import { countSubmissions, PAGE_SIZE, type AttemptMark } from "@/lib/submission-counts";
import { MAX_REFERENCE_LENGTH } from "@/lib/dictation";
import { MAX_PASTE_LENGTH, ownVariant } from "@/lib/paste-questions";
import { WRITTEN_KINDS, writtenKindLabel, writtenVariant, type WrittenKind } from "@/lib/written-work";

// The library opens without counts rather than wait longer for them.
const COUNTS_TIMEOUT_MS = 5_000;

export async function GET(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  const db = userClient(actor.accessToken);
  const { data, error } = await db.from("web_tests")
    .select("id,title,topic,language,grade_level,status,created_at,updated_at")
    .eq("owner_id", actor.id).order("created_at", { ascending: false }).limit(200);
  if (error) return jsonError("Could not load the test library.", 503);
  const tests = data || [];
  const signal = AbortSignal.timeout(COUNTS_TIMEOUT_MS);
  // A row exists only for a submitted work (drafts live in web_drafts); RLS limits rows to the teacher's own tests.
  const counts = await countSubmissions(tests.map(test => test.id as string), async (ids, after) => {
    let query = db.from("web_attempts").select("id,test_id,percentage").in("test_id", ids);
    if (after) query = query.gt("id", after);
    const { data: rows, error: countError } = await query.order("id", { ascending: true }).limit(PAGE_SIZE).abortSignal(signal);
    if (countError) console.error("Submission counts failed", { code: countError.code || "unknown" });
    return countError ? null : rows as AttemptMark[];
  });
  return Response.json({ tests: counts ? tests.map(test => ({ ...test, ...counts.get(test.id) })) : tests });
}

/** Create a written work (dictation, word dictation, copying or essay) or a test from the teacher's own questions; no AI is used. */
export async function POST(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  let body: { kind?: unknown; language?: unknown; title?: unknown; gradeLevel?: unknown; text?: unknown };
  try { body = await request.json(); } catch { return jsonError("Invalid written work."); }
  const own = body.kind === "own";
  if (!own && !(WRITTEN_KINDS as readonly unknown[]).includes(body.kind)) return jsonError("Choose the kind of work.");
  if (!["russian", "kazakh", "english"].includes(body.language as string)) return jsonError("Choose a language.");
  const kind = body.kind as WrittenKind;
  const language = body.language as "russian" | "kazakh" | "english";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!title) return jsonError("Enter a title.");
  // Pasted questions are read here again, so the types, answers and ids never come from the browser.
  const variant = text.length > (own ? MAX_PASTE_LENGTH : MAX_REFERENCE_LENGTH) ? null : own ? ownVariant(title, text) : writtenVariant(kind, language, title, text);
  if (!isValidVariant(variant)) {
    return jsonError(own ? "Paste at least one question with options and an answer (up to 100,000 characters)." : "Enter the text of the work (up to 6000 characters).");
  }
  const { data, error } = await userClient(actor.accessToken).from("web_tests").insert({
    owner_id: actor.id, title, topic: own ? title : writtenKindLabel(kind, language), language,
    grade_level: typeof body.gradeLevel === "string" ? body.gradeLevel.slice(0, 80) : "",
    variants: { "Variant A": variant }, status: "draft",
  }).select("id").single();
  if (error || !data) {
    console.error("Written work save failed", { code: error?.code || "unknown" });
    return jsonError("Could not save the work.", 503);
  }
  return Response.json({ id: data.id });
}
