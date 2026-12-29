# AGENTS.md — Fast install guide for coding agents

Repo: https://github.com/jamaahpees/nanobanana-image-generator-mcp
MCP server name: `NanoBanana-Image-Generator`
Tool: `generate_asset`
Models: `nb/nanobanana-flash` (default), `nb/nanobanana-pro`
Endpoint: `http://localhost:20128/v1/images/generations` (9Router)

## 1. Preconditions

- Node.js >= 18 and npm available.
- 9Router running on `http://localhost:20128` with an active `nanobanana` provider connection (Banana API key from https://bananaapi.io/api-key).
- API key available to the user. Never ask the user to paste it into chat, never commit it.

## 2. Install (pick one)

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.ps1 | iex
```

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.sh | bash
```

What the installer does:

1. Copies the server to `~/.config/opencode/mcp/nanobanana-image` (`-TargetDir` / `TARGET_DIR` to override).
2. Runs `npm ci --omit=dev`.
3. Keeps existing `~/.config/opencode/9router-local.key`; if missing and `NANOBANANA_IMAGE_API_KEY` is unset, prompts for the key (hidden input).
4. Registers `NanoBanana-Image-Generator` in `~/.config/opencode/opencode.jsonc` under `mcp.servers`, with a timestamped backup.
5. Runs stdio smoke test and checks tool `generate_asset`.

## 3. Manual install (fallback)

```bash
git clone https://github.com/jamaahpees/nanobanana-image-generator-mcp.git
cd nanobanana-image-generator-mcp
npm ci --omit=dev
```

Register in `~/.config/opencode/opencode.jsonc` inside `mcp.servers`:

```jsonc
"NanoBanana-Image-Generator": {
  "type": "local",
  "command": ["node", "C:\\Users\\<you>\\.config\\opencode\\mcp\\nanobanana-image\\index.js"]
}
```

Set the key (one line, no spaces):

```powershell
Set-Content -Path "$HOME\.config\opencode\9router-local.key" -Value "<API_KEY>" -NoNewline -Encoding ascii
```

Or set `NANOBANANA_IMAGE_API_KEY` in the MCP server environment.

## 4. Verify

```bash
node test/smoke.mjs
```

Expected output includes:

```text
initialize: {"name":"NanoBanana-Image-Generator","version":"1.1.0"}
tools: generate_asset
```

Live call (writes files, costs provider credit):

```bash
node test/smoke.mjs '{"request":"icon landing page personal branding minimalis","output_dir":"D:/tmp/nanobanana-image-test/icons","width":256,"height":256,"output_mode":"split"}'
```

Success means the tool output starts with `Result folder: file:///...` and lists PNG files + manifest.

## 5. Tool call cheat sheet

Required args only:

```json
{
  "request": "icon asset toko online modern",
  "output_dir": "D:/project/assets/icons"
}
```

Batch grid 2x2 split 256x256:

```json
{
  "request": "icon asset toko online modern",
  "output_dir": "D:/project/assets/icons",
  "project": "toko_online",
  "asset_type": "icon",
  "width": 256,
  "height": 256,
  "batch_count": 4,
  "layout": "grid",
  "rows": 2,
  "cols": 2,
  "output_mode": "split",
  "format": "png",
  "model": "nb/nanobanana-flash"
}
```

Rules:

- `output_dir` must be absolute; no temp fallback.
- `rows * cols` must equal `batch_count`.
- `whole` keeps original resolution; `split` crops/resizes to `width` x `height`.
- `negative_prompt` is merged into the prompt as `Avoid: ...`.
- Results are always returned as absolute paths plus `file://` URLs and a manifest path.

## 6. Config env vars

| Env | Default |
|---|---|
| `NANOBANANA_IMAGE_API_KEY` | unset (wins over key file) |
| `NANOBANANA_IMAGE_KEY_FILE` | `~/.config/opencode/9router-local.key` |
| `NANOBANANA_IMAGE_BASE_URL` | `http://localhost:20128/v1` |
| `NANOBANANA_IMAGE_TEMP_DIR` | `D:\tmp\nanobanana-image` (Windows), `<tmpdir>/nanobanana-image` |
| `NANOBANANA_IMAGE_TIMEOUT_MS` | `180000` |

## 7. Troubleshooting

- `API key not found` -> set `NANOBANANA_IMAGE_API_KEY` or write `~/.config/opencode/9router-local.key`.
- HTTP 401/403 from router -> wrong 9Router key; use the key configured in 9Router (`http://127.0.0.1:20128`).
- HTTP 429 quota -> provider quota exhausted; wait or switch model.
- Dashboard NanoBanana shows "Invalid API key" -> apply the 9Router patch in `D:\coding\9router-local\patches\fix-nanobanana-bananaapi.cjs` and restart 9Router.
- After installing, restart opencode so the MCP server is picked up.
