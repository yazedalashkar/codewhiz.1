import assert from "node:assert/strict";
import { test } from "node:test";
import { runGemini } from "../api/_gemini.js";

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("uses Gemini 3.8 Flash Interactions API with a structured JSON response", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init };
    return jsonResponse({
      output_text: JSON.stringify({ ar: "وصف عربي", en: "English description", title: "Tool", tags: ["JS"] }),
    });
  };

  const result = await runGemini({ apiKey: "test-secret", prompt: "Describe this tool" });

  assert.equal(result.model, "gemini-3.8-flash");
  assert.equal(result.ar, "وصف عربي");
  assert.equal(result.en, "English description");
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(request.url.includes("test-secret"), false);
  assert.equal(request.init.headers["x-goog-api-key"], "test-secret");
  const body = JSON.parse(request.init.body);
  assert.equal(body.model, "gemini-3.8-flash");
  assert.equal(body.generation_config.thinking_level, "low");
  assert.equal(body.response_format.mime_type, "application/json");
  assert.deepEqual(body.response_format.schema.required, ["ar", "en", "title", "tags"]);
});

test("falls back to the newest GenerateContent model in the API model list", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    const requestUrl = String(url);
    requests.push({ url: requestUrl, init });
    if (requestUrl.endsWith("/interactions")) return jsonResponse({ error: { message: "not found" } }, 404);
    if (requestUrl.includes("/models?pageSize=")) {
      return jsonResponse({
        models: [
          { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.10-flash", supportedGenerationMethods: ["generateContent"] },
          { name: "models/text-embedding", supportedGenerationMethods: ["embedContent"] },
        ],
      });
    }
    if (requestUrl.endsWith("/models/gemini-3.10-flash:generateContent")) {
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ ar: "عربي", en: "English" }) }] } }],
      });
    }
    throw new Error(`Unexpected request: ${requestUrl}`);
  };

  const result = await runGemini({ apiKey: "test-secret", prompt: "Describe this tool" });

  assert.equal(result.model, "gemini-3.10-flash");
  assert.ok(requests.every(({ url }) => !url.includes("test-secret")));
  const modelListRequest = requests.find(({ url }) => url.includes("/models?pageSize="));
  assert.equal(modelListRequest.init.headers["x-goog-api-key"], "test-secret");
  const generationRequest = requests.find(({ url }) => url.endsWith(":generateContent"));
  assert.equal(generationRequest.init.headers["x-goog-api-key"], "test-secret");
});
