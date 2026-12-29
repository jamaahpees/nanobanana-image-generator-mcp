#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

export const MODELS = ["nb/nanobanana-flash", "nb/nanobanana-pro"];
export const CATEGORIES = ["website_asset", "social_media", "print", "app_ui"];
export const DEFAULT_NEGATIVE =
  "text, watermark, blurry, deformed, extra limbs, low contrast, cluttered background";

const MIN_WORDS = {
  scene: 3,
  subject: 3,
  action: 2,
  setting: 3,
  details: 4,
  lighting: 2,
  camera: 2,
  style: 2,
  quality: 2,
  negative_prompt: 5,
};

const MIME_BY_EXT = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export function wordCount(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

export function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: "png", mime: "image/png" };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  if (buf.subarray(0, 4).toString("ascii") === "GIF8") {
    return { ext: "gif", mime: "image/gif" };
  }
  return null;
}

export function slugify(text, fallback = "asset") {
  const s = String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || fallback;
}

function autoFields(input, projectLabel) {
  const req = input.request.trim().replace(/[.]+$/, "");
  const assetType = input.asset_type || "icon";
  const category = input.asset_category || "website_asset";
  return {
    scene: `professional ${category.replace(/_/g, " ")} scene for ${req}`,
    subject: `${req} as the main focal subject`,
    action: `presented clearly in a balanced centered composition`,
    setting: `clean isolated background suitable for ${projectLabel} digital use`,
    details: `crisp edges, refined textures, consistent color palette, subtle depth accents`,
    lighting: `soft even studio lighting with gentle highlights`,
    camera: `front-facing orthographic view, sharp focus, ${assetType} framing`,
    style: `modern minimalist vector-inspired illustration`,
    quality: `high resolution, clean render, production-ready ${assetType}`,
    negative_prompt: DEFAULT_NEGATIVE,
  };
}

export function resolveFields(input) {
  const project = input.project || input.request.trim().split(/\s+/).slice(0, 4).join(" ");
  const auto = autoFields(input, slugify(project, "brand").replace(/-/g, " "));
  const resolved = {};
  for (const key of Object.keys(MIN_WORDS)) {
    const provided = typeof input[key] === "string" && input[key].trim().length > 0;
    const value = provided ? input[key].trim() : auto[key];
    if (provided && wordCount(value) < MIN_WORDS[key]) {
      throw new Error(
        `Field "${key}" too short: need at least ${MIN_WORDS[key]} words, got ${wordCount(value)}.`
      );
    }
    resolved[key] = value;
  }
  return { project, resolved };
}

export function composePrompt(f) {
  const base = [
    f.scene,
    f.subject,
    f.action,
    f.setting,
    `details: ${f.details}`,
    `lighting: ${f.lighting}`,
    `camera: ${f.camera}`,
    `style: ${f.style}`,
    `quality: ${f.quality}`,
  ].join(", ");
  return `${base}. Avoid: ${f.negative_prompt}.`;
}

export function readApiKey() {
  if (process.env.NANOBANANA_IMAGE_API_KEY && process.env.NANOBANANA_IMAGE_API_KEY.trim()) {
    return process.env.NANOBANANA_IMAGE_API_KEY.trim();
  }
  const keyFile =
    process.env.NANOBANANA_IMAGE_KEY_FILE ||
    path.join(os.homedir(), ".config", "opencode", "9router-local.key");
  try {
    const raw = fsSync.readFileSync(keyFile, "utf8");
    const key = raw.trim();
    if (key) return key;
  } catch {
    // fall through to error below
  }
  throw new Error(
    `API key not found. Set NANOBANANA_IMAGE_API_KEY or put the key in ${keyFile}.`
  );
}

export function getConfig() {
  const baseUrl = (process.env.NANOBANANA_IMAGE_BASE_URL || "http://localhost:20128/v1").replace(/\/+$/, "");
  const tempRoot =
    process.env.NANOBANANA_IMAGE_TEMP_DIR ||
    (process.platform === "win32"
      ? "D:\\tmp\\nanobanana-image"
      : path.join(os.tmpdir(), "nanobanana-image"));
  const timeoutMs = Number(process.env.NANOBANANA_IMAGE_TIMEOUT_MS || 180000);
  return { baseUrl, tempRoot, timeoutMs };
}

export function makeRunId(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(
    date.getHours()
  )}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

async function callRouter({ prompt, model, format, config, key }) {
  const url = `${config.baseUrl}/images/generations?response_format=binary`;
  const apiFormat = format === "jpg" ? "jpeg" : format;
  const body = {
    model,
    prompt,
    n: 1,
    size: "auto",
    quality: "auto",
    background: "auto",
    image_detail: "high",
    output_format: apiFormat,
    watermark: true,
    prompt_extend: true,
  };
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    throw new Error(`Router request failed (${url}): ${err.message}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const ct = res.headers.get("content-type") || "";
  if (!res.ok) {
    const snippet = buf.toString("utf8").slice(0, 300);
    throw new Error(`Router returned HTTP ${res.status}: ${snippet}`);
  }
  const looksJson = ct.includes("json") || (buf.length > 0 && buf[0] === 0x7b);
  if (looksJson) {
    let json;
    try {
      json = JSON.parse(buf.toString("utf8"));
    } catch {
      throw new Error("Router returned invalid JSON.");
    }
    if (json.error) {
      throw new Error(`Router error: ${JSON.stringify(json.error).slice(0, 300)}`);
    }
    const item = json.data && json.data[0];
    if (item && item.b64_json) {
      const out = Buffer.from(item.b64_json, "base64");
      if (sniffImage(out)) return out;
      throw new Error("Router JSON did not contain a valid image.");
    }
    if (item && item.url) {
      const imgRes = await fetch(item.url, { signal: AbortSignal.timeout(config.timeoutMs) });
      if (!imgRes.ok) throw new Error(`Image URL fetch failed: HTTP ${imgRes.status}`);
      const out = Buffer.from(await imgRes.arrayBuffer());
      if (sniffImage(out)) return out;
      throw new Error("Image URL did not return a valid image.");
    }
    throw new Error(`Unexpected router JSON response: ${buf.toString("utf8").slice(0, 200)}`);
  }
  if (!sniffImage(buf)) {
    throw new Error(
      `Router response is not a recognized image (content-type: ${ct || "unknown"}, ${buf.length} bytes).`
    );
  }
  return buf;
}

async function moveFile(src, dest) {
  try {
    await fs.rename(src, dest);
  } catch (err) {
    if (err.code !== "EXDEV") throw err;
    await fs.copyFile(src, dest);
    await fs.unlink(src);
  }
}

async function processImage(rawBuf, { outputMode, layout, rows, cols, width, height, format }) {
  if (outputMode === "whole") {
    return [rawBuf];
  }
  const encoder = (pipeline) => {
    const out = format === "jpg" ? pipeline.jpeg({ quality: 92 }) : pipeline[format]();
    return out.toBuffer();
  };
  if (layout === "grid") {
    const meta = await sharp(rawBuf).metadata();
    const cellW = Math.floor(meta.width / cols);
    const cellH = Math.floor(meta.height / rows);
    if (cellW < 8 || cellH < 8) {
      throw new Error(`Image too small to split into ${rows}x${cols} cells.`);
    }
    const results = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = await sharp(rawBuf)
          .extract({ left: c * cellW, top: r * cellH, width: cellW, height: cellH })
          .resize(width, height, { fit: "cover", position: "centre" })
          .toBuffer();
        results.push(await encoder(sharp(cell)));
      }
    }
    return results;
  }
  return [await encoder(sharp(rawBuf).resize(width, height, { fit: "cover", position: "centre" }))];
}

function fileUrl(p) {
  return pathToFileURL(p).href;
}

function folderUrl(dir) {
  const url = pathToFileURL(dir).href;
  return url.endsWith("/") ? url : `${url}/`;
}

async function runGeneration(input) {
  const config = getConfig();
  const key = readApiKey();

  const outputDir = input.output_dir;
  if (!path.isAbsolute(outputDir)) {
    throw new Error(`"output_dir" must be an absolute path, got: ${outputDir}`);
  }

  const batchCount = input.batch_count ?? 1;
  const width = input.width ?? input.height ?? 512;
  const height = input.height ?? input.width ?? 512;
  const rows = input.rows;
  const cols = input.cols;
  const layout = input.layout ?? (rows && cols ? "grid" : "single");
  const outputMode = input.output_mode ?? "whole";
  const format = input.format ?? "png";
  const model = input.model ?? MODELS[0];

  if (layout === "grid") {
    if (!rows || !cols) throw new Error('layout="grid" requires both "rows" and "cols".');
    if (rows * cols !== batchCount) {
      throw new Error(
        `Grid mismatch: rows(${rows}) * cols(${cols}) = ${rows * cols} but batch_count = ${batchCount}.`
      );
    }
  } else if (rows || cols) {
    throw new Error('"rows"/"cols" are only valid when layout="grid".');
  }
  if (outputMode === "split" && layout === "grid" && !["png", "jpg", "webp"].includes(format)) {
    throw new Error('format must be png, jpg, or webp.');
  }

  const { project, resolved } = resolveFields(input);
  const basePrompt = composePrompt(resolved);
  if (wordCount(basePrompt) < 40) {
    throw new Error(`Composed prompt too short (${wordCount(basePrompt)} words, need >= 40).`);
  }

  const assetType = input.asset_type || "icon";
  const projectSlug = slugify(project, "project");
  const assetSlug = slugify(assetType, "asset");
  const timestamp = makeRunId();
  const runDir = path.join(config.tempRoot, `${timestamp}-${Math.random().toString(36).slice(2, 6)}`);
  const rawDir = path.join(runDir, "raw");
  await fs.mkdir(rawDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });

  let raws = [];
  try {
    if (layout === "grid") {
      const gridPrompt = `${basePrompt} Asset sheet: a clean ${rows} by ${cols} grid of ${batchCount} separate ${assetType} designs, equal cell sizes, no borders, no text, no gaps.`;
      raws.push(await callRouter({ prompt: gridPrompt, model, format, config, key }));
    } else {
      for (let i = 0; i < batchCount; i++) {
        const variation =
          batchCount > 1
            ? ` Variation ${i + 1} of ${batchCount}: distinct composition, same style and subject.`
            : "";
        raws.push(
          await callRouter({ prompt: `${basePrompt}${variation}`, model, format, config, key })
        );
      }
    }

    const sniffedList = raws.map((buf) => {
      const s = sniffImage(buf);
      if (!s) throw new Error("Router returned data that is not a recognized image.");
      return s;
    });
    for (let i = 0; i < raws.length; i++) {
      await fs.writeFile(path.join(rawDir, `raw-${i + 1}.${sniffedList[i].ext}`), raws[i]);
    }

    const processed = [];
    if (layout === "grid") {
      const parts = await processImage(raws[0], {
        outputMode,
        layout,
        rows,
        cols,
        width,
        height,
        format,
      });
      parts.forEach((buf) => processed.push({ buf, ext: outputMode === "whole" ? sniffedList[0].ext : format }));
    } else {
      for (let i = 0; i < raws.length; i++) {
        const parts = await processImage(raws[i], {
          outputMode,
          layout,
          rows,
          cols,
          width,
          height,
          format,
        });
        parts.forEach((buf) => processed.push({ buf, ext: outputMode === "whole" ? sniffedList[i].ext : format }));
      }
    }

    const files = [];
    for (let i = 0; i < processed.length; i++) {
      const { buf, ext } = processed[i];
      const name = `${projectSlug}_${assetSlug}_${timestamp}_${String(i + 1).padStart(2, "0")}.${ext}`;
      const staged = path.join(runDir, name);
      await fs.writeFile(staged, buf);
      const dest = path.join(outputDir, name);
      await moveFile(staged, dest);
      const meta = await sharp(buf).metadata();
      files.push({
        path: dest,
        url: fileUrl(dest),
        bytes: buf.length,
        width: meta.width,
        height: meta.height,
        mime: MIME_BY_EXT[ext] || "application/octet-stream",
      });
    }

    const manifestName = `manifest-${timestamp}.json`;
    const manifestPath = path.join(outputDir, manifestName);
    const manifest = {
      createdAt: new Date().toISOString(),
      request: input.request,
      domain: "gambar",
      asset_category: input.asset_category || "website_asset",
      project,
      asset_type: assetType,
      model,
      prompt: basePrompt,
      negative_prompt: resolved.negative_prompt,
      width,
      height,
      batch_count: batchCount,
      layout,
      rows: layout === "grid" ? rows : null,
      cols: layout === "grid" ? cols : null,
      output_mode: outputMode,
      format: outputMode === "whole" ? "original" : format,
      output_dir: outputDir,
      folder_url: folderUrl(outputDir),
      files,
    };
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    await fs.rm(runDir, { recursive: true, force: true });

    const lines = [
      `Result folder: ${folderUrl(outputDir)}`,
      `Output dir: ${outputDir}`,
      `Manifest: ${manifestPath}`,
      `Manifest URL: ${fileUrl(manifestPath)}`,
      `Model: ${model}`,
      `Mode: ${outputMode} (${layout}${layout === "grid" ? ` ${rows}x${cols}` : ""})`,
      `Prompt: ${basePrompt}`,
      "Files:",
      ...files.map((f) => `- ${f.path}\n  ${f.url} (${f.width}x${f.height}, ${f.bytes} bytes, ${f.mime})`),
    ];
    return { manifest, text: lines.join("\n") };
  } catch (err) {
    err.message = `${err.message}\nTemp kept for debugging: ${runDir}`;
    throw err;
  }
}

export const toolInputSchema = z
  .object({
    request: z.string().min(3).describe("Brief request, e.g. 'icon landing page personal branding minimalis'."),
    output_dir: z.string().min(1).describe("Absolute output folder. Mandatory; no temp fallback."),
    domain: z.enum(["gambar"]).optional().describe("Asset hierarchy domain. Default: gambar."),
    asset_category: z.enum(CATEGORIES).optional().describe("Asset category. Default: website_asset."),
    project: z.string().optional().describe("Project/brand name. Auto-derived from request if omitted."),
    asset_type: z.string().optional().describe("Asset type, e.g. icon, hero_banner. Default: icon."),
    scene: z.string().optional().describe("Global scene/mood (min 3 words)."),
    subject: z.string().optional().describe("Main subject (min 3 words)."),
    action: z.string().optional().describe("Action/pose (min 2 words)."),
    setting: z.string().optional().describe("Surrounding environment (min 3 words)."),
    details: z.string().optional().describe("Fine details, textures, materials (min 4 words)."),
    lighting: z.string().optional().describe("Lighting setup (min 2 words)."),
    camera: z.string().optional().describe("Camera angle/lens/framing (min 2 words)."),
    style: z.string().optional().describe("Visual style (min 2 words)."),
    quality: z.string().optional().describe("Quality level (min 2 words)."),
    negative_prompt: z.string().optional().describe("What to avoid (min 5 words). Merged into prompt as 'Avoid: ...'."),
    width: z.number().int().min(64).max(4096).optional().describe("Target asset width in px. Default 512."),
    height: z.number().int().min(64).max(4096).optional().describe("Target asset height in px. Default 512."),
    batch_count: z.number().int().min(1).max(16).optional().describe("Number of assets (1-16). Default 1."),
    layout: z.enum(["single", "grid"]).optional().describe("single = separate generations; grid = one sprite sheet."),
    rows: z.number().int().min(1).max(16).optional().describe("Grid rows (layout=grid only)."),
    cols: z.number().int().min(1).max(16).optional().describe("Grid cols (layout=grid only)."),
    output_mode: z.enum(["whole", "split"]).optional().describe("whole = original resolution, no crop; split = crop/resize to width x height. Default whole."),
    format: z.enum(["png", "jpg", "webp"]).optional().describe("Output format for split mode. Default png."),
    model: z.enum(MODELS).optional().describe("Image model. Default nb/nanobanana-flash."),
  })
  .strict();

export function createServer() {
  const server = new McpServer({
    name: "NanoBanana-Image-Generator",
    version: "1.1.0",
  });

  server.registerTool(
    "generate_asset",
    {
      title: "Generate NanoBanana image asset",
      description:
        "Generate structured image assets with NanoBanana models (nb/nanobanana-flash, nb/nanobanana-pro) through a 9Router-compatible /v1/images/generations endpoint. " +
        "Only request and output_dir are required; prompt stages, size, batch, layout, crop mode and format " +
        "are auto-filled when omitted. Prompt stages are composed global -> specific -> detail, negative_prompt " +
        "is merged into the prompt as 'Avoid: ...'. Results are written to output_dir with a manifest and returned " +
        "as absolute paths plus file:// URLs. output_dir must be absolute.",
      inputSchema: toolInputSchema,
    },
    async (args) => {
      try {
        const { text } = await runGeneration(args);
        return { content: [{ type: "text", text }] };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: `Error: ${err.message}` }] };
      }
    }
  );

  return server;
}

export { runGeneration };

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[NanoBanana-Image-Generator] MCP server ready on stdio");
}
