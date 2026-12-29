# Arsitektur — NanoBanana-Image-Generator MCP

## Komponen

```text
opencode / MCP client
        | stdio JSON-RPC
        v
index.js (McpServer + tool generate_asset)
        |
        +--> resolveFields()  auto-fill + validasi minimum kata
        +--> composePrompt()  global -> spesifik -> detail + Avoid
        +--> callRouter()     POST <base>/images/generations?response_format=binary
        +--> sniffImage()     magic bytes PNG/JPEG/WebP/GIF
        +--> processImage()   sharp: whole | split single | split grid
        +--> moveFile()       rename, fallback copy+unlink (EXDEV)
        +--> manifest         manifest-<timestamp>.json
        v
output_dir (final) + temp run dir (dihapus saat sukses)
```

## Modul dalam `index.js`

| Fungsi | Tanggung jawab |
|---|---|
| `readApiKey` | Env `NANOBANANA_IMAGE_API_KEY` -> file `NANOBANANA_IMAGE_KEY_FILE` -> default `~/.config/opencode/9router-local.key`. |
| `getConfig` | Base URL, temp root, timeout dari env. |
| `resolveFields` | Auto-fill 10 field prompt; tolak field yang diberikan tapi di bawah minimum kata. |
| `composePrompt` | Rangkai prompt final; gabung negative sebagai `Avoid: ...`. |
| `callRouter` | Request gambar; dukung binary, JSON `b64_json`, JSON `url`. |
| `sniffImage` | Deteksi format dari magic bytes. |
| `processImage` | `whole` = apa adanya; `split` = resize/crop cover; `grid` = extract sel lalu resize. |
| `runGeneration` | Orkestrasi penuh: temp, generate, proses, move, manifest, cleanup. |
| `createServer` | Registrasi tool MCP. |

## Alur Data

1. Input divalidasi `toolInputSchema` (Zod strict).
2. `resolveFields` menentukan `project` dan 10 field prompt.
3. `composePrompt` menghasilkan prompt final; dicek >= 40 kata.
4. `callRouter` mengirim payload ke router dan mengembalikan Buffer gambar.
5. Raw Buffer ditulis ke `<temp>/<run-id>/raw/`.
6. `processImage` menghasilkan daftar Buffer final.
7. File final ditulis ke temp run lalu di-move ke `output_dir`.
8. Manifest ditulis ke `output_dir`.
9. Temp run dihapus; output teks dikembalikan.

## Konfigurasi

| Env | Default | Catatan |
|---|---|---|
| `NANOBANANA_IMAGE_API_KEY` | - | Prioritas pertama. |
| `NANOBANANA_IMAGE_KEY_FILE` | `~/.config/opencode/9router-local.key` | Dibaca jika env key kosong. |
| `NANOBANANA_IMAGE_BASE_URL` | `http://localhost:20128/v1` | Trailing slash dipangkas. |
| `NANOBANANA_IMAGE_TEMP_DIR` | `D:\tmp\nanobanana-image` (Windows), `<tmpdir>/nanobanana-image` | Root workspace temp. |
| `NANOBANANA_IMAGE_TIMEOUT_MS` | `180000` | Timeout per request. |

## Keputusan Desain

- **Negative prompt digabung ke prompt** (`Avoid: ...`), bukan field terpisah, karena keputusan pengguna dan kompatibilitas router.
- **Selalu `n: 1`**; batch single dilakukan dengan loop agar setiap gambar punya file sendiri dan mudah diproses.
- **`output_dir` wajib absolut** untuk mencegah file nyasar ke temp.
- **Temp di D:** untuk Windows agar drive C tidak penuh; dipindah ke `output_dir` setelah diproses.
- **Sniff magic bytes** karena router mengembalikan JPEG walau diminta PNG.
- **Manifest per run** untuk jejak prompt, parameter, dan daftar file.
