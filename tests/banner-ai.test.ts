import test from "node:test";
import assert from "node:assert/strict";
import { aiConfig, buildPrompt, extractImage, generateBannerArt, requestBody, setClockForTest, cropPercent, BannerAiError, GEMINI_ENDPOINT, MAX_ATTEMPTS } from "../lib/banner-ai";

test("AI への指示: 画像を順に説明し、ロゴ・キャラクターは描き直させない。描く文字は見出しとコードだけ、発売日は描かせない", () => {
  const prompt = buildPrompt("booster", {
    roles: ["keyVisual", "titleLogo", "package", "shopLogo"],
    heading: "ONE PIECE CARD GAME",
    code: "OP-18",
    note: "もっと赤く" + "あ".repeat(400),
  });
  assert.match(prompt, /Image 1 is the official key visual/);
  assert.match(prompt, /Image 2 is the official title logo/);
  assert.match(prompt, /Image 3 is the product package/);
  assert.match(prompt, /Image 4 is the shop logo/);
  assert.match(prompt, /Do not redraw, replace or add characters/);
  assert.match(prompt, /match the colors of the key visual/);
  assert.match(prompt, /"ONE PIECE CARD GAME" in small white letters/);
  assert.match(prompt, /"OP-18" in bold italic silver/);
  assert.match(prompt, /Do not draw any other text, letters, numbers or dates/);
  assert.match(prompt, /bottom-right corner/);
  assert.match(prompt, /Additional request from the shop staff: もっと赤く/);
  assert.ok(prompt.length < 3500);
  const plain = buildPrompt("starter", { roles: ["keyVisual"] });
  assert.match(plain, /side by side in a row/);
  assert.doesNotMatch(plain, /Image 2/);
  assert.doesNotMatch(plain, /Additional request/);
  assert.match(plain, /Do not draw any text/);
});

test("送る中身: 指示と画像（並べた順）を input に、大きさと縦横を response_format に入れる", () => {
  const body = requestBody("gemini-nano-banana-3", "p", [{ mimeType: "image/png", base64: "QUJD" }, { mimeType: "image/png", base64: "REVG" }], "2K");
  assert.deepEqual(body.input, [
    { type: "text", text: "p" },
    { type: "image", mime_type: "image/png", data: "QUJD" },
    { type: "image", mime_type: "image/png", data: "REVG" },
  ]);
  assert.deepEqual(body.response_format, { type: "image", aspect_ratio: "21:9", image_size: "2K" });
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
  // 渡す順がばらばらでも、キービジュアル → ロゴ → パッケージ → 店のロゴの順で送る
  const input = {
    images: [
      { role: "titleLogo" as const, bytes: new Uint8Array([9]), mimeType: "image/png" },
      { role: "keyVisual" as const, bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" },
    ],
    pattern: "booster" as const,
  };
  let sent: { url: string; init: RequestInit } | null = null;
  const ok = (async (url: string, init: RequestInit) => {
    sent = { url, init };
    return new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: "AAA" }] }] }));
  }) as unknown as typeof fetch;
  const art = await generateBannerArt(input, ok, env);
  assert.equal(art.base64, "AAA");
  assert.equal(sent!.url, GEMINI_ENDPOINT);
  assert.equal((sent!.init.headers as Record<string, string>)["x-goog-api-key"], "secret-key");
  const sentBody = JSON.parse(String(sent!.init.body));
  assert.equal(sentBody.input[1].data, "AQID");
  assert.equal(sentBody.input[2].data, "CQ==");
  assert.match(sentBody.input[0].text, /Image 2 is the official title logo/);

  const denied = (async () => new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(generateBannerArt(input, denied, env), (error: BannerAiError) => /GEMINI_API_KEY/.test(error.message) && !error.message.includes("secret-key"));
  const empty = (async () => new Response(JSON.stringify({ steps: [] }))) as unknown as typeof fetch;
  await assert.rejects(generateBannerArt(input, empty, env), /絵を返しませんでした/);
  await assert.rejects(generateBannerArt(input, ok, {}), (error: BannerAiError) => error.status === 503);
});

test("やり直し: 503・時間切れ・絵のない応答は自動でやり直し、通ればその絵を返す。429・403 はやり直さない", async () => {
  let now = 0;
  setClockForTest({ now: () => now, sleep: async (ms) => { now += ms; } });
  try {
    const env = { GEMINI_API_KEY: "k" };
    const input = { images: [{ role: "keyVisual" as const, bytes: new Uint8Array([1]), mimeType: "image/png" }], pattern: "booster" as const };
    const image = JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: "OK" }] }] });
    let calls = 0;
    const flaky = (async () => {
      calls++;
      now += 10_000;
      if (calls === 1) return new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 503 });
      if (calls === 2) throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
      return new Response(image);
    }) as unknown as typeof fetch;
    const art = await generateBannerArt(input, flaky, env);
    assert.equal(art.base64, "OK");
    assert.equal(art.attempts, 3);

    calls = 0;
    const busy = (async () => { calls++; return new Response("{}", { status: 503 }); }) as unknown as typeof fetch;
    await assert.rejects(generateBannerArt(input, busy, env), /混み合っていて.*HTTP 503/);
    assert.equal(calls, MAX_ATTEMPTS);

    calls = 0;
    const quota = (async () => { calls++; return new Response("{}", { status: 429 }); }) as unknown as typeof fetch;
    await assert.rejects(generateBannerArt(input, quota, env), (error: BannerAiError) => error.status === 429);
    assert.equal(calls, 1);

    // 時間が残っていなければ、やり直さない
    calls = 0;
    const slow = (async () => { calls++; now += 160_000; return new Response("{}", { status: 503 }); }) as unknown as typeof fetch;
    await assert.rejects(generateBannerArt(input, slow, env), /HTTP 503/);
    assert.equal(calls, 1);
  } finally {
    setClockForTest();
  }
});

test("縦横の比: 21:9 なら上下 5%、16:9 なら 16% 切れる。指示の余白もそれに合わせ、21:9 を断られたら 16:9 で作り直す", async () => {
  assert.equal(cropPercent("21:9"), 5);
  assert.equal(cropPercent("16:9"), 16);
  assert.match(buildPrompt("booster", { roles: ["keyVisual"] }), /top and bottom 5% of the image will be cropped/);
  assert.match(buildPrompt("booster", { roles: ["keyVisual"], aspectRatio: "16:9" }), /top and bottom 16% of the image will be cropped/);
  assert.match(buildPrompt("booster", { roles: ["keyVisual", "package"] }), /whole \(never cut by the frame\)/);

  let now = 0;
  setClockForTest({ now: () => now, sleep: async (ms) => { now += ms; } });
  try {
    const ratios: string[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      const sent = JSON.parse(String(init.body));
      ratios.push(sent.response_format.aspect_ratio);
      if (sent.response_format.aspect_ratio === "21:9")
        return new Response(JSON.stringify({ error: { message: "Unsupported aspect_ratio: 21:9" } }), { status: 400 });
      assert.match(sent.input[0].text, /top and bottom 16%/);
      return new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "image", mime_type: "image/png", data: "OK" }] }] }));
    }) as unknown as typeof fetch;
    const input = { images: [{ role: "keyVisual" as const, bytes: new Uint8Array([1]), mimeType: "image/png" }], pattern: "booster" as const };
    const art = await generateBannerArt(input, fetcher, { GEMINI_API_KEY: "k" });
    assert.deepEqual(ratios, ["21:9", "16:9"]);
    assert.equal(art.aspectRatio, "16:9");
  } finally {
    setClockForTest();
  }
});
