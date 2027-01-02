import type { NextRequest } from "next/server";
import { actorFromRequest, jsonError } from "@/lib/auth";
import { parseSettings } from "@/lib/assessment";
import { countLink, openNow, type OpenLink, type StoredLink, type SubmittedMark } from "@/lib/open-links";
import { publicTestUrl } from "@/lib/public-url";
import { PAGE_SIZE } from "@/lib/submission-counts";
import { userClient } from "@/lib/supabase";
import type { ClassRow } from "@/lib/types";

// The newest links that are not closed by hand; most of them are past their deadline.
const MAX_LINKS = 500;
const TIMEOUT_MS = 5_000;

/** The teacher's links open for students now, with counts only: no names, emails or answers. */
export async function GET(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (!actor || actor.role !== "teacher") return jsonError("Teacher sign-in required.", 401);
  const db = userClient(actor.accessToken);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const [links, classes] = await Promise.all([
    db.from("web_share_links")
      .select("id,token,test_id,class_id,variant_name,settings,is_active,created_at,web_tests!inner(title,language)")
      .eq("owner_id", actor.id).eq("is_active", true).eq("web_tests.status", "published")
      .order("created_at", { ascending: false }).limit(MAX_LINKS).abortSignal(signal),
    db.from("web_classes").select("id,name,is_active,created_at,web_class_members(id,email,student_id,created_at)")
      .eq("owner_id", actor.id).order("created_at", { ascending: false }).limit(PAGE_SIZE).abortSignal(signal),
  ]);
  const failure = links.error || classes.error;
  if (failure) {
    console.error("Open links failed", { code: failure.code || "unknown" });
    return jsonError("Could not load links.", 503);
  }
  const rows = (classes.data || []) as ClassRow[];
  const stored = (links.data || []) as unknown as StoredLink[];
  const open = openNow(stored.map(link => ({ ...link, settings: parseSettings(link.settings) })), rows);

  const testIds = [...new Set(open.map(link => link.test_id))];
  const marks: SubmittedMark[] = [];
  for (let after = ""; testIds.length;) {
    let query = db.from("web_attempts").select("id,test_id,link_id,student_id").in("test_id", testIds);
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id", { ascending: true }).limit(PAGE_SIZE).abortSignal(signal);
    // A partial count is never shown as the real one.
    if (error) {
      console.error("Open link counts failed", { code: error.code || "unknown" });
      return jsonError("Could not load links.", 503);
    }
    marks.push(...data);
    if (data.length < PAGE_SIZE) break;
    after = data[data.length - 1].id;
  }
  return Response.json({ links: open.map((link): OpenLink => ({
    id: link.id, test_id: link.test_id, title: link.web_tests.title, language: link.web_tests.language,
    class_id: link.class_id, class_name: rows.find(row => row.id === link.class_id)?.name ?? null,
    listed: link.settings.allowed_students.length > 0, variant_name: link.variant_name,
    deadline_at: link.settings.deadline_at, created_at: link.created_at,
    url: publicTestUrl(request.nextUrl.origin, link.token), ...countLink(link, rows, marks),
  })) });
}
