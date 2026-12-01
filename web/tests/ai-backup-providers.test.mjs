import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("./") && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL?.includes("/lib/")) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const input = { topic: "Фотосинтез", count: 2, type: "multiple_choice", language: "russian", gradeLevel: "7", objective: "" };
const payload = () => {
  const questions = [1, 2].map((n) => ({ id: `q${n}`, type: "multiple_choice", question: `Вопрос ${n}?`, options: ["А", "Б", "В", "Г"], correct_answer: "А", explanation: "Потому что А.", skill_tag: "фотосинтез", source_reference: "" }));
  return { choices: [{ message: { content: JSON.stringify({ title: "Тест", instructions: "Ответьте.", questions }) } }] };
};

const KEYS = ["GROQ_API_KEY", "CEREBRAS_API_KEY", "GEMINI_API_KEY", "CEREBRAS_MODEL", "GEMINI_MODEL", "GROQ_MODEL", "GROQ_MODELS"];

async function withProviders(env, handler, run) {
  const original = globalThis.fetch;
  const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, { GROQ_API_KEY: "gsk_groq_secret", ...env });
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = { url: String(url), key: init.headers.authorization, body: JSON.parse(init.body) };
    calls.push(call);
    return handler(call);
  };
  try { await run(calls); } finally {
    globalThis.fetch = original;
    for (const key of KEYS) saved[key] === undefined ? delete process.env[key] : (process.env[key] = saved[key]);
  }
}

test("a backup provider joins the end of the pool only when its key is set", async () => {
  const { modelPool } = await import("../lib/groq.ts");
  await withProviders({}, () => Response.json(payload()), async () => {
    assert.deepEqual(modelPool(), ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]);
  });
  await withProviders({ CEREBRAS_API_KEY: "csk_x", GEMINI_API_KEY: "gem_x", GEMINI_MODEL: " gemini-custom " }, () => Response.json(payload()), async () => {
    assert.deepEqual(modelPool(), ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b", "cerebras:gpt-oss-120b", "gemini:gemini-custom"]);
  });
});

test("when every Groq model is busy, the backup answers with its own key and URL and Groq-only settings left out", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  await withProviders({ CEREBRAS_API_KEY: "csk_cerebras_secret" }, (call) => call.url.includes("cerebras.ai")
    ? Response.json(payload()) : new Response("{}", { status: 429 }), async (calls) => {
    const variants = await generateVariants(input);
    assert.equal(variants["Variant C"].questions.length, 2);
    const backup = calls.filter((call) => call.url.includes("cerebras.ai"));
    assert.equal(backup.length, 3, "one request for each variant");
    for (const call of backup) {
      assert.equal(call.url, "https://api.cerebras.ai/v1/chat/completions");
      assert.equal(call.key, "Bearer csk_cerebras_secret");
      assert.equal(call.body.model, "gpt-oss-120b");
      assert.equal("include_reasoning" in call.body, false);
      assert.equal("reasoning_format" in call.body, false);
      assert.equal(call.body.response_format.type, "json_schema");
    }
    // Neither key is ever sent to the other provider.
    for (const call of calls) assert.equal(call.url.includes("groq.com") ? call.key : "Bearer gsk_groq_secret", "Bearer gsk_groq_secret");
    assert.equal(calls.some((call) => call.url.includes("groq.com") && call.key.includes("csk_")), false);
  });
});

test("a backup with a wrong key is skipped, the next backup still works", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  await withProviders({ CEREBRAS_API_KEY: "csk_bad", GEMINI_API_KEY: "gem_good" }, (call) => {
    if (call.url.includes("groq.com")) return new Response("{}", { status: 429 });
    if (call.url.includes("cerebras.ai")) return new Response("{}", { status: 401 });
    return Response.json(payload());
  }, async (calls) => {
    const variants = await generateVariants(input);
    assert.equal(variants["Variant A"].questions.length, 2);
    const gemini = calls.find((call) => call.url.includes("generativelanguage.googleapis.com"));
    assert.equal(gemini.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    assert.equal(gemini.key, "Bearer gem_good");
    assert.equal(gemini.body.model, "gemini-3.8-flash");
  });
});

test("without any backup key a fully busy Groq still ends in rate_limit, as before", async () => {
  const { generateVariants, GroqGenerationError } = await import("../lib/groq.ts");
  await withProviders({}, () => new Response("{}", { status: 429 }), async (calls) => {
    await assert.rejects(generateVariants(input), (error) => error instanceof GroqGenerationError && error.reason === "rate_limit");
    assert.equal(calls.length, 9);
  });
});
