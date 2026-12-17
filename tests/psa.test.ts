import test from "node:test";
import assert from "node:assert/strict";
import { lookupPsaCert, lookupPsaImages, readPsaImages, readPsaResponse } from "../lib/psa";

const body = (change = {}) => ({
  IsValidRequest: true, ServerMessage: "Request successful",
  PSACert: {
    CertNumber: "12345678", Year: "2024", Brand: "ONE PIECE JAPANESE OP09-EMPERORS IN THE NEW WORLD", CardNumber: "119",
    Subject: "MONKEY D. LUFFY", Variety: "ALTERNATE ART", CardGrade: "GEM MT 10", ...change,
  },
});

test("PSAのラベルから、型番・言語・グレード・特徴を読む", () => {
  const label = readPsaResponse(body(), "12345678");
  assert.deepEqual(label.found, {
    game: "ワンピースカード", language: "ja", card_number: "OP09-119", features: "パラレル",
    title_en: "2024 ONE PIECE JAPANESE OP09-EMPERORS IN THE NEW WORLD #119 MONKEY D. LUFFY ALTERNATE ART PSA 10",
  });
  assert.deepEqual([label.grade, label.notes], ["10", []]);
  assert.equal(readPsaResponse(body({ CardGrade: "MINT 9" }), "12345678").grade, "9");
  assert.equal(readPsaResponse(body({ CardGrade: "NM-MT+ 8.5" }), "12345678").grade, "8.5");
});

test("新しい窓口（api.collectors.com）の応答も読む", () => {
  const label = readPsaResponse({
    number: "12345678", issuerName: "PSA", status: "Valid", gradeValue: 10, gradeShortDescription: "GEM MT", gradeLongDescription: "GEM MINT",
    specDetails: {
      itemNumber: "119", variety: "ALTERNATE ART",
      categoryDetails: { setName: "ONE PIECE JAPANESE OP09-EMPERORS IN THE NEW WORLD", yearIssued: "2024" },
      subjectDetails: [{ name: "MONKEY D. LUFFY" }],
    },
  }, "12345678");
  assert.equal(label.found.title_en, "2024 ONE PIECE JAPANESE OP09-EMPERORS IN THE NEW WORLD #119 MONKEY D. LUFFY ALTERNATE ART PSA 10");
  assert.deepEqual([label.grade, label.found.card_number, label.found.features], ["10", "OP09-119", "パラレル"]);
  assert.throws(() => readPsaResponse({ number: "87654321", specDetails: {} }, "12345678"), /違う鑑定番号/);
});

test("言い切れない項目は入れずに知らせる", () => {
  // 名前が型番のカードと合わない（別の弾の番号を持つ再録など）
  const other = readPsaResponse(body({ Subject: "NAMI", Variety: "WANTED ALTERNATE ART", CardGrade: "AUTHENTIC" }), "12345678");
  assert.deepEqual([other.found.card_number, other.found.features, other.grade, other.notes.length], [undefined, undefined, "", 3]);
  const english = readPsaResponse(body({ Brand: "ONE PIECE OP09-EMPERORS IN THE NEW WORLD" }), "12345678");
  assert.equal(english.found.language, "en");
  assert.equal(english.notes.length, 1);
});

test("見つからない番号・違う番号・読めない応答・エラーを止める", async () => {
  assert.throws(() => readPsaResponse({ IsValidRequest: true, ServerMessage: "No data found" }, "1"), /見つかりません/);
  assert.throws(() => readPsaResponse({ IsValidRequest: false, ServerMessage: "Invalid CertNo" }, "1"), /形が正しくありません/);
  assert.throws(() => readPsaResponse(body(), "87654321"), /違う鑑定番号/);
  assert.throws(() => readPsaResponse(null, "1"), /読めませんでした/);
  let sent: [string, string] | undefined;
  const reply = (status: number, data: unknown = null): typeof fetch => async (url, init) => {
    sent = [String(url), new Headers(init?.headers).get("x-api-key") ?? ""];
    return new Response(status === 204 ? null : JSON.stringify(data), { status });
  };
  assert.equal((await lookupPsaCert("12345678", "key", reply(200, body()))).grade, "10");
  assert.deepEqual(sent, ["https://api.collectors.com/v1/developer/certificate/12345678", "key"]);
  await assert.rejects(lookupPsaCert("12345678", "key", reply(429)), /25回/);
  await assert.rejects(lookupPsaCert("12345678", "key", reply(401)), /401/);
  await assert.rejects(lookupPsaCert("12345678", "key", reply(404)), /見つかりません/);
  await assert.rejects(lookupPsaCert("12345678", "key", reply(500)), /鍵を確認/);
  const answer = (body: string) => async () => new Response(body, { status: 403 });
  await assert.rejects(lookupPsaCert("12345678", "key", answer("<html><title>Just a moment...</title></html>")), /止められました.*Just a moment/);
  await assert.rejects(lookupPsaCert("12345678", "key", answer('"Not approved"')), /断られました.*Not approved/);
  await assert.rejects(lookupPsaCert("12345678", "key", answer('{"Message":"Access to this API is limited to approved customers."}')), /承認がまだ/);
  await assert.rejects(lookupPsaCert("12345678", "key", reply(204)), /見つかりません/);
});

test("PSAの写真のURLを表と裏に分ける", async () => {
  const list = [
    { IsFrontImage: true, ImageURL: "https://example.com/front.jpg" },
    { IsFrontImage: false, ImageURL: "https://example.com/back.jpg" },
    { IsFrontImage: false, ImageURL: "http://example.com/insecure.jpg" },
  ];
  assert.deepEqual(readPsaImages(list), { front: "https://example.com/front.jpg", back: "https://example.com/back.jpg" });
  assert.deepEqual(readPsaImages(null), {});
  // 新しい窓口の形（名前で表・裏を決める。小さい見本は使わない）
  assert.deepEqual(readPsaImages({ imaging: { frontThumbnailUrl: "https://e.com/ft.jpg", frontImageUrl: "https://e.com/f.jpg", backImageUrl: "https://e.com/b.jpg" } }),
    { front: "https://e.com/f.jpg", back: "https://e.com/b.jpg" });
  assert.deepEqual(readPsaImages({ imaging: { images: [{ isFront: false, url: "https://e.com/b.jpg" }, { isFront: true, url: "https://e.com/f.jpg" }] } }),
    { front: "https://e.com/f.jpg", back: "https://e.com/b.jpg" });
  // 本物の窓口の形（2026-12-18）: imageDetails の一覧。面は imageSide、小さい見本は使わず大きいものを優先する
  assert.deepEqual(readPsaImages({ imageDetails: [
    { imageSide: "Front", imageSize: "Thumbnail", imageUrl: "https://i.com/ft.jpg", imageType: "Image" },
    { imageSide: "Front", imageSize: "Medium", imageUrl: "https://i.com/fm.jpg", imageType: "Image" },
    { imageSide: "Front", imageSize: "Large", imageUrl: "https://i.com/fl.jpg", imageType: "Image" },
    { imageSide: "Back", imageSize: "Large", imageUrl: "https://i.com/bl.jpg", imageType: "Image" },
  ] }), { front: "https://i.com/fl.jpg", back: "https://i.com/bl.jpg" });
  assert.deepEqual(readPsaImages({ imageDetails: [{ imageSide: "BACK", imageSize: "", imageUrl: "https://i.com/b.jpg", imageType: "" }] }),
    { back: "https://i.com/b.jpg" });
  let url = "";
  const images = await lookupPsaImages("12345678", "key", async (input) => {
    url = String(input);
    return new Response(JSON.stringify(list.slice(0, 1)));
  });
  assert.equal(url, "https://api.collectors.com/v1/developer/certificate/12345678?sections=imaging");
  assert.deepEqual(images, { front: "https://example.com/front.jpg" });
  await assert.rejects(lookupPsaImages("12345678", "key", async () => new Response(JSON.stringify({ imaging: { photo: "https://e.com/161623076.jpg?x=1" } }))),
    /写真のURLが見つかりません.*項目: imaging \/ 写真らしい項目: \{"imaging":\{"photo":"url\(#\.jpg\)"\}\}/);
  // 取れないときは、面・大きさの短い文字は見せる
  await assert.rejects(lookupPsaImages("12345678", "key", async () => new Response(JSON.stringify({ imageDetails: [{ imageSide: "Top", imageUrl: "https://e.com/x.jpg" }] }))),
    /\{"imageDetails":\[\{"imageSide":"Top","imageUrl":"url\(x\.jpg\)"\}\]\}/);
});
