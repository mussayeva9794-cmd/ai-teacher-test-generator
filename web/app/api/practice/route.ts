import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { adminClient } from "@/lib/supabase-admin";
import { isValidVariant, studentVariant } from "@/lib/assessment";
import { selectShareVariant } from "@/lib/share-variant";
import { correctText } from "@/lib/answer-format";
import { instantiateProblem } from "@/lib/problem";
import { questionScore } from "@/lib/scoring";
import type { Question, TestVariant } from "@/lib/types";

const MAX_ATTEMPTS = 200;
const MAX_PROBLEMS = 100;

type Practice = { test_id: string; title: string; topic: string | null; question: Question };

/**
 * The problems of the tests this student has handed in. Only these: practice
 * must not show the answer to a test the student has not taken yet.
 */
async function practiceProblems(studentId: string): Promise<Practice[] | null> {
  let admin: ReturnType<typeof adminClient>;
  try { admin = adminClient(); } catch { return null; }
  const { data: attempts, error } = await admin.from("web_attempts").select("test_id,link_id,variant_name")
    .eq("student_id", studentId).order("submitted_at", { ascending: false }).limit(MAX_ATTEMPTS);
  if (error) return null;
  if (!attempts?.length) return [];
  const [{ data: tests, error: testsError }, { data: links, error: linksError }] = await Promise.all([
    admin.from("web_tests").select("id,title,topic,variants").in("id", [...new Set(attempts.map((row) => row.test_id as string))]),
    admin.from("web_share_links").select("id,variant_snapshot").in("id", [...new Set(attempts.map((row) => row.link_id as string))]),
  ]);
  if (testsError || linksError) return null;
  const testById = new Map((tests || []).map((test) => [test.id as string, test]));
  const snapshotById = new Map((links || []).map((link) => [link.id as string, link.variant_snapshot]));
  const seen = new Set<string>();
  const found: Practice[] = [];
  for (const attempt of attempts) {
    const test = testById.get(attempt.test_id as string);
    if (!test) continue;
    const variant: TestVariant | null = selectShareVariant(snapshotById.get(attempt.link_id as string), test.variants as Record<string, unknown>, attempt.variant_name as string, isValidVariant);
    for (const question of variant?.questions ?? []) {
      const key = `${test.id}:${question.id}`;
      if (question.type !== "problem" || seen.has(key) || found.length >= MAX_PROBLEMS) continue;
      seen.add(key);
      found.push({ test_id: test.id as string, title: test.title as string, topic: (test.topic as string | null) ?? null, question });
    }
  }
  return found;
}

async function studentActor(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor) return { error: jsonError("Sign in with a student account.", 401) };
  if (actor.role !== "student") return { error: jsonError("Student account required.", 403) };
  return { actor };
}

/** The list of problems the student can practise. */
export async function GET(request: NextRequest) {
  const { actor, error } = await studentActor(request);
  if (!actor) return error;
  const problems = await practiceProblems(actor.id);
  if (!problems) return jsonError("Could not load your tests.", 503);
  return Response.json({ problems: problems.map(({ test_id, title, topic, question }) => ({ test_id, question_id: question.id, title, topic })) });
}

/**
 * One practice step: "new" gives a problem with the numbers of a seed, "check"
 * grades an answer for that seed, "hint" returns the worked solution. Nothing
 * is stored and no attempt or score is touched.
 */
export async function POST(request: NextRequest) {
  const { actor, error } = await studentActor(request);
  if (!actor) return error;
  let body: { test_id?: unknown; question_id?: unknown; seed?: unknown; action?: unknown; answer?: unknown };
  try { body = await request.json(); } catch { return jsonError("Invalid request body."); }
  if (!body || typeof body !== "object" || typeof body.test_id !== "string" || typeof body.question_id !== "string" ||
      !Number.isInteger(body.seed) || (body.seed as number) < 0 || (body.seed as number) > 2_000_000_000 ||
      (body.action !== "new" && body.action !== "check" && body.action !== "hint") ||
      (body.action === "check" && (typeof body.answer !== "string" || body.answer.length > 200))) return jsonError("Invalid request body.");
  const problems = await practiceProblems(actor.id);
  if (!problems) return jsonError("Could not load your tests.", 503);
  const template = problems.find((item) => item.test_id === body.test_id && item.question.id === body.question_id)?.question;
  if (!template) return jsonError("Problem not found.", 404);
  // The "practice" prefix keeps these numbers apart from the ones of the real test.
  const instance = instantiateProblem(template, `practice:${actor.id}:${body.test_id}:${body.question_id}:${body.seed}`);
  if (!instance.correct_answer) return jsonError("Problem not found.", 404);
  if (body.action === "new") {
    return Response.json({ question: studentVariant({ title: "", instructions: "", questions: [instance] }).questions[0] });
  }
  if (body.action === "hint") return Response.json({ hint: instance.explanation || "" });
  return Response.json({ correct: questionScore(instance, body.answer) === 1, right: correctText(instance), explanation: instance.explanation || "" });
}
