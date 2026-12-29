# NanoBanana-Image-Generator MCP

Local MCP server (stdio) for generating structured image assets through a 9Router-compatible OpenAI images endpoint (`POST /v1/images/generations`).

- Structured prompt: global -> specific -> detail.
- Negative prompt merged into the prompt as `Avoid: ...`.
- Size, batch, sprite-sheet grid, whole/split output.
- Mandatory absolute `output_dir`, temp workspace on `D:` (Windows), manifest per run.
- Results returned as Windows paths + `file://` URLs. No base64 in tool output.
- No credentials in source. Key comes from env or a key file.

## Requirements

- Node.js >= 18 (tested on Node 26)
- A running 9Router-compatible router at `http://localhost:20128/v1` (configurable)
- API key for that router

## Quick install

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.ps1 | iex
```

Linux / macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.sh | bash
```

Coding agents: see [AGENTS.md](AGENTS.md) for a copy-paste fast install and verification guide.

The installer:
1. Checks Node >= 18.
2. Copies the server to `~/.config/opencode/mcp/nanobanana-image` (override with `-TargetDir` / `TARGET_DIR`).
3. Runs `npm ci --omit=dev`.
4. Stores the API key in `~/.config/opencode/9router-local.key` (skipped if env `NANOBANANA_IMAGE_API_KEY` is set or the file already exists).
5. Registers `NanoBanana-Image-Generator` in `~/.config/opencode/opencode.jsonc` (with a timestamped backup) when possible.
6. Runs a stdio smoke test (`initialize` + `tools/list`).

Restart opencode after install.

## Manual install

```bash
git clone https://github.com/jamaahpees/nanobanana-image-generator-mcp.git
cd nanobanana-image-generator-mcp
npm ci --omit=dev
```

Register in `~/.config/opencode/opencode.jsonc` under `mcp.servers`:

```jsonc
"NanoBanana-Image-Generator": {
  "type": "local",
  "command": ["node", "C:\\Users\\<you>\\.config\\opencode\\mcp\\nanobanana-image\\index.js"]
}
```

Set the key (one line, no spaces):

```powershell
Set-Content -Path "$HOME\.config\opencode\9router-local.key" -Value "<your-key>" -NoNewline -Encoding ascii
```

Or set `NANOBANANA_IMAGE_API_KEY` in the MCP server environment.

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `NANOBANANA_IMAGE_API_KEY` | unset | API key. Wins over key file. |
| `NANOBANANA_IMAGE_KEY_FILE` | `~/.config/opencode/9router-local.key` | File with one-line API key. |
| `NANOBANANA_IMAGE_BASE_URL` | `http://localhost:20128/v1` | Router base URL. |
| `NANOBANANA_IMAGE_TEMP_DIR` | `D:\tmp\nanobanana-image` (Windows), `<tmpdir>/nanobanana-image` (other) | Temp workspace. |
| `NANOBANANA_IMAGE_TIMEOUT_MS` | `180000` | Per-request timeout. |

## Tool: `generate_asset`

Only two parameters are required. Everything else is auto-filled by the server when omitted (the calling agent or the user may override any field).

### Required

| Param | Type | Notes |
|---|---|---|
| `request` | string (min 3 chars) | Brief, e.g. `"icon landing page personal branding minimalis"`. |
| `output_dir` | string | Absolute folder. Created if missing. No temp fallback. |

### Optional

| Param | Type / values | Default |
|---|---|---|
| `domain` | `gambar` | `gambar` |
| `asset_category` | `website_asset`, `social_media`, `print`, `app_ui` | `website_asset` |
| `project` | string | first 4 words of `request` |
| `asset_type` | string | `icon` |
| `scene` | string, min 3 words | auto from request |
| `subject` | string, min 3 words | auto from request |
| `action` | string, min 2 words | auto |
| `setting` | string, min 3 words | auto |
| `details` | string, min 4 words | auto |
| `lighting` | string, min 2 words | auto |
| `camera` | string, min 2 words | auto |
| `style` | string, min 2 words | auto |
| `quality` | string, min 2 words | auto |
| `negative_prompt` | string, min 5 words | `text, watermark, blurry, deformed, extra limbs, low contrast, cluttered background` |
| `width` / `height` | int 64-4096 | 512 x 512 |
| `batch_count` | int 1-16 | 1 |
| `layout` | `single`, `grid` | `grid` if `rows` and `cols` given, else `single` |
| `rows` / `cols` | int 1-16 | required for `grid`; `rows * cols` must equal `batch_count` |
| `output_mode` | `whole`, `split` | `whole` |
| `format` | `png`, `jpg`, `webp` | `png` |
| `model` | `nb/nanobanana-flash`, `nb/nanobanana-pro` | `nb/nanobanana-flash` |

Composed prompt:

```text
<scene>, <subject>, <action>, <setting>, details: <details>, lighting: <lighting>, camera: <camera>, style: <style>, quality: <quality>. Avoid: <negative_prompt>.
```

Composed prompt must be at least 40 words.

### Modes

- `whole`: keep original resolution from the router, no crop/resize. `single` + batch N saves N images; `grid` saves one sprite sheet.
- `split` + `single`: each generated image is resized/cropped (cover, center) to `width` x `height`.
- `split` + `grid`: one sprite sheet is cut into `rows` x `cols` cells, each resized/cropped to `width` x `height`.

### Output

- Temp raw: `<temp dir>/<run-id>/raw/`.
- Final files: moved to `output_dir`, named `<project>_<asset_type>_<timestamp>_<index>.<ext>`.
- Manifest: `output_dir/manifest-<timestamp>.json` (request, model, prompt, negative prompt, parameters, files, folder URL).
- Temp run folder is deleted on success; kept on failure for debugging.
- Tool output starts with the result folder URL, then lists each file path + `file://` URL, dimensions, bytes, MIME.

### Example call arguments

```json
{
  "request": "icon landing page personal branding minimalis",
  "output_dir": "C:\\project\\personal-branding\\assets\\icons",
  "project": "personal_branding",
  "asset_type": "icon",
  "width": 256,
  "height": 256,
  "batch_count": 4,
  "layout": "grid",
  "rows": 2,
  "cols": 2,
  "output_mode": "split",
  "format": "png"
}
```

## Testing

```bash
npm test
node test/smoke.mjs '{"request":"icon landing page personal branding minimalis","output_dir":"D:\\tmp\\nanobanana-image-test\\icons"}'
```

`test/smoke.mjs` runs a real stdio session (`initialize` -> `tools/list` -> optional `tools/call`).

## Security

- Never commit keys. `.gitignore` blocks `*.key`, `.env`, `manifest-*.json`.
- Key file default: `~/.config/opencode/9router-local.key`, one line, no spaces.
- Rotate any key that was pasted into chat or logs.

## License

MIT
