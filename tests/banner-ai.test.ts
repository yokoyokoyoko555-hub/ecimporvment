import test from "node:test";
import assert from "node:assert/strict";
import { aiConfig, buildPrompt, extractImage, generateBannerArt, requestBody, BannerAiError, GEMINI_ENDPOINT } from "../lib/banner-ai";

test("AI への指示: 文字・ロゴを描かせず、キャラクターを描き直させない。追加の指示は長さを切って足す", () => {
  const prompt = buildPrompt("booster", "もっと赤く" + "あ".repeat(400));
  assert.match(prompt, /Do not draw any text, letters, numbers, logos/);
  assert.match(prompt, /Do not redraw, replace or add characters/);
  assert.match(prompt, /left 35%/);
  assert.match(prompt, /Additional request from the shop staff: もっと赤く/);
  assert.ok(prompt.length < 2000);
  assert.doesNotMatch(buildPrompt("starter"), /Additional request/);
  assert.match(buildPrompt("starter"), /side by side in a row/);
  assert.match(prompt, /far right 15%/);
});

test("送る中身: 指示と絵を input に、大きさと縦横を response_format に入れる", () => {
  const body = requestBody("gemini-nano-banana-3", "p", { mimeType: "image/png", base64: "QUJD" }, "2K");
  assert.deepEqual(body.input, [{ type: "text", text: "p" }, { type: "image", mime_type: "image/png", data: "QUJD" }]);
  assert.deepEqual(body.response_format, { type: "image", aspect_ratio: "16:9", image_size: "2K" });
});

test("設定: 鍵がなければ使えない。版と大きさは環境変数で変えられ、変な大きさは 2K に戻す", () => {
  assert.equal(aiConfig({}).ready, false);
  assert.deepEqual(aiConfig({ GEMINI_API_KEY: " k ", GEMINI_IMAGE_MODEL: "gemini-3.1-flash-image", GEMINI_IMAGE_SIZE: "4k" }), {
    key: "k", model: "gemini-3.1-flash-image", size: "4K", ready: true,
  });
  assert.equal(aiConfig({ GEMINI_API_KEY: "k", GEMINI_IMAGE_SIZE: "8K" }).size, "2K");
});

test("応答から絵を取り出す: model_output の image。考え中の絵は使わない。output_image の形も読む", () => {
  const response = {
    steps: [
      { type: "thought", content: [{ type: "image", mime_type: "image/png", data: "THOUGHT" }] },
      { type: "model_output", content: [{ type: "text", text: "here" }, { type: "image", mime_type: "image/jpeg", data: "FINAL" }] },
    ],
  };
  assert.deepEqual(extractImage(response), { mimeType: "image/jpeg", base64: "FINAL" });
  assert.deepEqual(extractImage({ output_image: { data: "X", mime_type: "image/png" } }), { mimeType: "image/png", base64: "X" });
  assert.equal(extractImage({ steps: [{ type: "thought", content: [{ type: "image", data: "T" }] }] }), null);
  assert.equal(extractImage(null), null);
});

test("絵を作る: 鍵をヘッダーで送り、失敗は鍵を出さない短い説明にする", async () => {
  const env = { GEMINI_API_KEY: "secret-key" };
  const input = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", pattern: "booster" as const };
  let sent: { url: string; init: RequestInit } | null = null;
  const ok = (async (url: string, init: RequestInit) => {
    sent = { url, init };
    return new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: "AAA" }] }] }));
  }) as unknown as typeof fetch;
  const art = await generateBannerArt(input, ok, env);
  assert.equal(art.base64, "AAA");
  assert.equal(sent!.url, GEMINI_ENDPOINT);
  assert.equal((sent!.init.headers as Record<string, string>)["x-goog-api-key"], "secret-key");
  assert.equal(JSON.parse(String(sent!.init.body)).input[1].data, "AQID");

  const denied = (async () => new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(generateBannerArt(input, denied, env), (error: BannerAiError) => /GEMINI_API_KEY/.test(error.message) && !error.message.includes("secret-key"));
  const empty = (async () => new Response(JSON.stringify({ steps: [] }))) as unknown as typeof fetch;
  await assert.rejects(generateBannerArt(input, empty, env), /絵を返しませんでした/);
  await assert.rejects(generateBannerArt(input, ok, {}), (error: BannerAiError) => error.status === 503);
});
