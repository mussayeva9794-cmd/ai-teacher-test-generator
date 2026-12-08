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

const KEYS = ["GROQ_API_KEY", "CEREBRAS_API_KEY", "GEMINI_API_KEY", "CEREBRAS_MODEL", "GEMINI_MODEL", "GROQ_MODEL", "GROQ_MODELS",
  "OPENROUTER_API_KEY", "MISTRAL_API_KEY", "NVIDIA_API_KEY", "SAMBANOVA_API_KEY", "OPENROUTER_MODEL", "MISTRAL_MODEL", "NVIDIA_MODEL", "SAMBANOVA_MODEL"];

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

const longInput = { ...input, sourceText: "Есеп. ".repeat(1700) };

test("a request over a model's token limit (413) passes to the next model", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  await withProviders({}, (call) => call.body.model === "openai/gpt-oss-120b"
    ? new Response(JSON.stringify({ error: { code: "rate_limit_exceeded" } }), { status: 413 })
    : Response.json(payload()), async (calls) => {
    const variants = await generateVariants(input);
    assert.equal(variants["Variant C"].questions.length, 2);
    assert.equal(calls.filter((call) => call.body.model === "openai/gpt-oss-120b").length, 1, "tried once, then skipped");
  });
});

test("when every model still finds the material too large, it is retried with less and the stored source stays whole", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  const lengths = [];
  await withProviders({}, (call) => {
    const text = call.body.messages[1].content.match(/primary context: ([\s\S]*?)\nReturn only/)?.[1] ?? "";
    lengths.push(text.length);
    return text.length > 3000 ? new Response("{}", { status: 413 }) : Response.json(payload());
  }, async () => {
    const variants = await generateVariants(longInput);
    assert.ok(lengths.some((length) => length > 3000 && length <= 3600), "first cut to what Groq can carry");
    assert.ok(lengths.some((length) => length >= 2400 && length <= 3000), "then less");
    for (const variant of Object.values(variants)) assert.equal(variant.source_text, longInput.sourceText.slice(0, 12000));
  });
});

test("material that is already short is not trimmed: a 413 stays an error", async () => {
  const { generateVariants, GroqGenerationError } = await import("../lib/groq.ts");
  await withProviders({}, () => new Response("{}", { status: 413 }), async () => {
    await assert.rejects(generateVariants({ ...input, sourceText: "Қысқа мәтін." }), (error) => error instanceof GroqGenerationError && error.upstreamStatus === 413);
  });
});

test("a refused reply is logged with the rule that failed, not its content", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  const bad = { id: "p", type: "problem", question: "ε = {ε}", correct_answer: "", explanation: "", skill_tag: "", variables: [{ name: "ε", min: 1, max: 5, step: 1 }], formula: "ε*zzz", unit: "м" };
  try {
    await withProviders({}, () => Response.json({ choices: [{ message: { content: JSON.stringify({ title: "T", instructions: "", questions: [bad, bad] }) } }] }), async () => {
      await assert.rejects(generateVariants({ ...input, type: "problem" }));
    });
  } finally { console.warn = originalWarn; }
  const rejected = warnings.find(([message]) => message === "AI test rejected");
  assert.ok(rejected, "logged");
  assert.deepEqual(rejected[1].problems, ["formula_invalid"]);
  assert.deepEqual(rejected[1].sample[0], { issue: "formula_invalid", names: ["eps:1..5"], formula: "eps*zzz" }, "the math is logged after repair");
  assert.equal(JSON.stringify(warnings).includes("ε = "), false, "no question text in the log");
});

test("how much material a Groq request can carry depends on the script", async () => {
  const { safeSourceChars } = await import("../lib/groq.ts");
  assert.equal(safeSourceChars("Электр және магнетизм. ".repeat(50)), 3600);
  assert.equal(safeSourceChars("Electricity and magnetism. ".repeat(50)), 9000);
  assert.equal(safeSourceChars(""), 9000);
});

test("long material goes to a backup provider first and is not cut; with Groq only it is cut up front", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  const seen = [];
  const handler = (call) => {
    seen.push({ url: call.url, chars: (call.body.messages[1].content.match(/primary context: ([\s\S]*?)\nReturn only/)?.[1] ?? "").length });
    return Response.json(payload());
  };
  await withProviders({ CEREBRAS_API_KEY: "csk_x" }, handler, async () => {
    await generateVariants(longInput);
    assert.ok(seen.every((item) => item.url.includes("cerebras.ai")), "no Groq call for long material");
    assert.ok(seen.every((item) => item.chars === longInput.sourceText.length), "whole material");
  });
  seen.length = 0;
  await withProviders({}, handler, async () => {
    await generateVariants(longInput);
    assert.ok(seen.every((item) => item.url.includes("groq.com") && item.chars === 3600), "cut before the first request");
  });
  // Short material still starts on Groq even with a backup configured.
  seen.length = 0;
  await withProviders({ CEREBRAS_API_KEY: "csk_x" }, handler, async () => {
    await generateVariants({ ...input, sourceText: "Қысқа мәтін." });
    assert.ok(seen.every((item) => item.url.includes("groq.com")));
  });
});

test("all six backups join in order when their keys are set", async () => {
  const { modelPool } = await import("../lib/groq.ts");
  const env = { CEREBRAS_API_KEY: "a", GEMINI_API_KEY: "b", OPENROUTER_API_KEY: "c", MISTRAL_API_KEY: "d", NVIDIA_API_KEY: "e", SAMBANOVA_API_KEY: "f" };
  await withProviders(env, () => Response.json(payload()), async () => {
    assert.deepEqual(modelPool().slice(3), ["cerebras:gpt-oss-120b", "gemini:gemini-3.8-flash", "openrouter:openai/gpt-oss-120b:free",
      "mistral:mistral-medium-latest", "nvidia:openai/gpt-oss-120b", "sambanova:gpt-oss-120b"]);
  });
});

test("a backup answering 503 hands over to the next one; Mistral gets no reasoning_effort, everyone gets max_tokens", async () => {
  const { generateVariants } = await import("../lib/groq.ts");
  await withProviders({ GEMINI_API_KEY: "gem", MISTRAL_API_KEY: "mis" }, (call) => {
    if (call.url.includes("groq.com")) return new Response("{}", { status: 429 });
    if (call.url.includes("googleapis.com")) return Response.json({ error: { code: 503, message: "high demand" } }, { status: 503 });
    return Response.json(payload());
  }, async (calls) => {
    const variants = await generateVariants(input);
    assert.equal(variants["Variant B"].questions.length, 2);
    const mistral = calls.filter((call) => call.url === "https://api.mistral.ai/v1/chat/completions");
    assert.equal(mistral.length, 3);
    for (const call of mistral) {
      assert.equal(call.key, "Bearer mis");
      assert.equal(call.body.model, "mistral-medium-latest");
      assert.equal("reasoning_effort" in call.body, false);
      assert.equal("max_completion_tokens" in call.body, false);
      assert.equal(typeof call.body.max_tokens, "number");
    }
    const gemini = calls.find((call) => call.url.includes("googleapis.com"));
    assert.equal(typeof gemini.body.reasoning_effort, "string");
  });
});
