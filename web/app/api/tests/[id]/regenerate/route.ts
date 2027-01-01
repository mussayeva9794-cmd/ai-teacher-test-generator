import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { generateQuestion, GroqGenerationError, groqErrorResponse, type GenerateInput } from "@/lib/groq";
import { quotaErrorResponse, releaseGenerationWindow, reserveGenerationWindow } from "@/lib/generation-quota";
import { userClient } from "@/lib/supabase";
import { adminClient } from "@/lib/supabase-admin";
import { questionDifficulty } from "@/lib/question-difficulty";
import { isWrittenType, QUESTION_TYPES } from "@/lib/question-validation";
import type { QuestionType, TestRow } from "@/lib/types";

// Same budget as full generation: one question can still go through retries and the fallback model.
export const maxDuration = 300;

const LANGUAGES = ["russian", "kazakh", "english"] as const;

/**
 * Write one replacement question. Nothing is saved here: the teacher sees the
 * new question in the editor and keeps it by saving the test.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  const { id } = await params;
  let body: { variant_name?: unknown; question_id?: unknown; question?: unknown; type?: unknown; skill_tag?: unknown };
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      typeof body.variant_name !== "string" || typeof body.question_id !== "string") return jsonError("Invalid request body.");
  const db = userClient(actor.accessToken);
  const { data, error } = await db.from("web_tests").select("id,title,topic,language,grade_level,variants")
    .eq("id", id).eq("owner_id", actor.id).maybeSingle();
  if (error || !data) return jsonError("Test not found.", 404);
  const test = data as Pick<TestRow, "id" | "title" | "topic" | "language" | "grade_level" | "variants">;
  // Only the test's own variants; never inherited names such as "__proto__".
  const variant = test.variants && typeof test.variants === "object" && Object.hasOwn(test.variants, body.variant_name)
    ? test.variants[body.variant_name] : undefined;
  if (!variant || !Array.isArray(variant.questions)) return jsonError("Question not found.", 404);
  // The editor may hold unsaved edits or a question that is not saved yet, so it
  // sends what it shows, the topic too; a saved question decides its type itself.
  const stored = variant.questions.find((question) => question?.id === body.question_id);
  const type = stored?.type ?? (typeof body.type === "string" && (QUESTION_TYPES as readonly string[]).includes(body.type) ? body.type as QuestionType : null);
  if (!type) return jsonError("Question not found.", 404);
  if (isWrittenType(type)) return jsonError("AI cannot replace a written work.");
  const saved = {
    id: body.question_id, type,
    question: stored?.question ?? "",
    // A stored topic that was not edited stays whole: AI may have written a longer one than the editor takes.
    skill_tag: typeof body.skill_tag === "string" && body.skill_tag !== stored?.skill_tag ? body.skill_tag.trim().slice(0, 120) : stored?.skill_tag ?? "",
  };
  const language = (LANGUAGES as readonly string[]).includes(test.language) ? test.language as GenerateInput["language"] : "russian";
  const difficulty = questionDifficulty(test.variants, body.variant_name, saved.id);
  const current = typeof body.question === "string" ? body.question.slice(0, 1000) : saved.question;

  const reservation = await reserveGenerationWindow(db, "light");
  if (reservation.status !== "allowed") return quotaErrorResponse(reservation);
  try {
    const question = await generateQuestion({
      topic: test.topic || test.title, type: saved.type, language,
      gradeLevel: test.grade_level || "", objective: saved.skill_tag || "",
      // A test made from the teacher's material keeps its replacements on it.
      sourceText: typeof variant.source_text === "string" ? variant.source_text : "",
      avoid: [current, ...variant.questions.filter((item) => item.id !== saved.id).map((item) => item.question)],
    }, difficulty);
    const taken = new Set(variant.questions.map((item) => item.id));
    let newId = "";
    do newId = `${difficulty}-r${crypto.randomUUID().slice(0, 8)}`; while (taken.has(newId));
    return Response.json({ question: { ...question, id: newId, skill_tag: saved.skill_tag || question.skill_tag } });
  } catch (cause) {
    await releaseGenerationWindow(adminClient, actor.id, reservation.window, reservation.kind);
    const reason = cause instanceof GroqGenerationError ? cause.reason : "upstream";
    console.error("Question regeneration failed", { reason });
    if (reason === "invalid_response") return jsonError("AI returned an incomplete test. Retry or add more source material.", 503);
    return groqErrorResponse(cause);
  }
}
