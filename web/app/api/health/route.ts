import { networkErrorCode } from "@/lib/network-error";

export async function GET(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseSecret = process.env.SUPABASE_SECRET_KEY?.replace(/\s+/g, "");
  const groqKey = process.env.GROQ_API_KEY?.replace(/\s+/g, "");
  const groqModel = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
  const supabaseConfigured = Boolean(supabaseUrl && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && supabaseSecret);
  const supabaseUrlValid = (() => {
    try {
      const parsed = new URL(supabaseUrl || "");
      return parsed.protocol === "https:" && parsed.hostname.endsWith(".supabase.co") && ["", "/"].includes(parsed.pathname);
    } catch {
      return false;
    }
  })();
  const supabaseSecretFormatValid = Boolean(supabaseSecret && (
    /^sb_secret_[a-zA-Z0-9_-]{20,}$/.test(supabaseSecret) || /^eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(supabaseSecret)
  ));
  const groqKeyFormatValid = Boolean(groqKey && /^gsk_[a-zA-Z0-9_-]{20,}$/.test(groqKey));
  let supabaseAdminConnected = false;
  let supabaseAdminErrorCode: string | null = null;
  let supabaseNetworkErrorCode: string | null = null;
  let supabaseAdminStatus: number | null = null;
  if (supabaseConfigured && supabaseUrl && supabaseSecret) {
    try {
      const response = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/web_profiles?select=id&limit=1`, {
        headers: { apikey: supabaseSecret, authorization: `Bearer ${supabaseSecret}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      supabaseAdminStatus = response.status;
      supabaseAdminConnected = response.ok;
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { code?: string };
        const code = response.headers.get("sb-error-code") || payload.code || "request_failed";
        supabaseAdminErrorCode = /^[a-zA-Z0-9_-]{1,50}$/.test(code) ? code : "request_failed";
      }
    } catch (error) {
      supabaseAdminErrorCode = "request_failed";
      supabaseNetworkErrorCode = networkErrorCode(error);
    }
  }

  let groqConnected = false;
  let groqModelAvailable = false;
  let groqStatus: number | null = null;
  let groqNetworkErrorCode: string | null = null;
  if (groqKey) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { authorization: `Bearer ${groqKey}` },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      groqStatus = response.status;
      groqConnected = response.ok;
      if (response.ok) {
        const payload = await response.json() as { data?: Array<{ id?: string }> };
        groqModelAvailable = Boolean(payload.data?.some((model) => model.id === groqModel));
      }
    } catch (error) {
      groqStatus = null;
      groqNetworkErrorCode = networkErrorCode(error);
    }
  }
  const healthy = supabaseConfigured && supabaseUrlValid && supabaseSecretFormatValid &&
    supabaseAdminConnected && groqKeyFormatValid && groqConnected && groqModelAvailable;
  // Strangers get only ok/degraded; the details need the cron secret.
  const cronSecret = process.env.CRON_SECRET?.trim();
  const detailed = Boolean(cronSecret) && request.headers.get("authorization") === `Bearer ${cronSecret}`;
  if (!detailed) {
    return Response.json({ status: healthy ? "ok" : "degraded" }, {
      status: healthy ? 200 : 503, headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=40" },
    });
  }
  return Response.json({
    status: healthy ? "ok" : "degraded",
    supabase_configured: supabaseConfigured,
    supabase_url_valid: supabaseUrlValid,
    supabase_secret_format_valid: supabaseSecretFormatValid,
    supabase_admin_connected: supabaseAdminConnected,
    supabase_admin_status: supabaseAdminStatus,
    supabase_admin_error_code: supabaseAdminErrorCode,
    supabase_network_error_code: supabaseNetworkErrorCode,
    groq_configured: Boolean(groqKey),
    groq_key_format_valid: groqKeyFormatValid,
    groq_connected: groqConnected,
    groq_model_available: groqModelAvailable,
    groq_status: groqStatus,
    groq_network_error_code: groqNetworkErrorCode,
  }, { status: healthy ? 200 : 503, headers: { "Cache-Control": "private, no-store" } });
}
