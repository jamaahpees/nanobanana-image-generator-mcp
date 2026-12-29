import test from "node:test";
import assert from "node:assert/strict";
import {
  composePrompt,
  resolveFields,
  sniffImage,
  slugify,
  toolInputSchema,
  wordCount,
} from "../index.js";

test("wordCount counts whitespace separated words", () => {
  assert.equal(wordCount("  a  b\tc\n"), 3);
  assert.equal(wordCount(""), 0);
});

test("sniffImage detects png, jpeg, webp", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
  assert.equal(sniffImage(png).ext, "png");
  assert.equal(sniffImage(jpg).ext, "jpg");
  assert.equal(sniffImage(webp).ext, "webp");
  assert.equal(sniffImage(Buffer.from("not an image")), null);
});

test("slugify normalizes text", () => {
  assert.equal(slugify("Personal Branding!"), "personal-branding");
  assert.equal(slugify(""), "asset");
});

test("resolveFields auto-fills and composes detailed prompt", () => {
  const { project, resolved } = resolveFields({
    request: "icon landing page personal branding minimalis",
  });
  assert.equal(project, "icon landing page personal");
  const prompt = composePrompt(resolved);
  assert.ok(wordCount(prompt) >= 40, `prompt too short: ${wordCount(prompt)}`);
  assert.match(prompt, /^professional website asset scene/);
  assert.match(prompt, /\. Avoid: text, watermark, blurry/);
});

test("resolveFields rejects provided field below min words", () => {
  assert.throws(
    () => resolveFields({ request: "icon landing page", negative_prompt: "blurry text" }),
    /negative_prompt/
  );
});

test("input schema requires request and output_dir and rejects unknown keys", () => {
  const ok = toolInputSchema.safeParse({
    request: "icon landing page",
    output_dir: "C:\\tmp\\icons",
  });
  assert.equal(ok.success, true);
  const missing = toolInputSchema.safeParse({ request: "icon landing page" });
  assert.equal(missing.success, false);
  const extra = toolInputSchema.safeParse({
    request: "icon landing page",
    output_dir: "C:\\tmp\\icons",
    bogus: true,
  });
  assert.equal(extra.success, false);
});
