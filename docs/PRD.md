# PRD — NanoBanana-Image-Generator MCP

Versi: 1.0.0
Tanggal: 2026-12-29
Status: Final

## 1. Ringkasan

NanoBanana-Image-Generator adalah MCP server lokal (stdio) yang membungkus endpoint gambar 9Router (`POST /v1/images/generations`). Server menerima brief singkat, merakit prompt detail terstruktur (global -> spesifik -> detail), menggabungkan negative prompt, mengatur ukuran/batch/potong, menyimpan hasil ke folder yang wajib ditentukan, dan mengembalikan lokasi file dalam bentuk path Windows dan URL `file://`.

## 2. Latar Belakang

Generate gambar lewat LLM sering menghasilkan prompt pendek, inkonsisten, tanpa negative prompt, dan file berserakan di folder temp. Untuk aset website (icon, hero banner, thumbnail) dibutuhkan:

- prompt detail yang dipaksa lengkap,
- ukuran dan batch yang pasti,
- kemampuan potong sprite sheet menjadi aset terpisah,
- lokasi file yang jelas dan wajib,
- jejak manifest tiap run.

## 3. Tujuan

1. Satu tool `generate_asset` cukup dengan `request` + `output_dir`.
2. Prompt selalu tersusun global -> spesifik -> detail, minimal 40 kata.
3. Negative prompt selalu ada dan digabung sebagai `Avoid: ...`.
4. Ukuran, batch 1-16, layout single/grid, mode whole/split terkontrol.
5. Hasil selalu dilaporkan: folder URL, path file, URL file, manifest.
6. Tidak ada credential di source maupun repo.

## 4. Non-Goal

- Bukan editor gambar interaktif.
- Bukan hosting/CDN.
- Bukan manajemen/rotasi API key.
- Bukan penjamin kualitas artistik model.

## 5. Pengguna & Use Case

- Agent opencode yang butuh aset gambar dari brief singkat.
- Personal branding: icon landing page, logo mark.
- Toko online: thumbnail produk, banner kategori.
- Batch aset: 4-16 icon dari satu sprite sheet.

## 6. Kebutuhan Fungsional

### 6.1 Tool

Nama server: `NanoBanana-Image-Generator`.
Nama tool: `generate_asset`.
Input divalidasi Zod strict; field tak dikenal ditolak.

### 6.2 Hierarki aset

| Field | Nilai | Default |
|---|---|---|
| `domain` | `gambar` | `gambar` |
| `asset_category` | `website_asset`, `social_media`, `print`, `app_ui` | `website_asset` |
| `project` | string | 4 kata pertama `request` |
| `asset_type` | string | `icon` |

### 6.3 Prompt

Urutan wajib global -> spesifik -> detail:

| Urutan | Field | Minimum kata | Default auto-fill |
|---|---|---|---|
| 1 | `scene` | 3 | `professional <category> scene for <request>` |
| 2 | `subject` | 3 | `<request> as the main focal subject` |
| 3 | `action` | 2 | `presented clearly in a balanced centered composition` |
| 4 | `setting` | 3 | `clean isolated background suitable for <project> digital use` |
| 5 | `details` | 4 | `crisp edges, refined textures, consistent color palette, subtle depth accents` |
| 6 | `lighting` | 2 | `soft even studio lighting with gentle highlights` |
| 7 | `camera` | 2 | `front-facing orthographic view, sharp focus, <asset_type> framing` |
| 8 | `style` | 2 | `modern minimalist vector-inspired illustration` |
| 9 | `quality` | 2 | `high resolution, clean render, production-ready <asset_type>` |
| 10 | `negative_prompt` | 5 | `text, watermark, blurry, deformed, extra limbs, low contrast, cluttered background` |

Aturan:

- Field yang diberikan user dan di bawah minimum kata -> error.
- Field kosong -> auto-fill.
- Prompt final: `<scene>, <subject>, <action>, <setting>, details: <details>, lighting: <lighting>, camera: <camera>, style: <style>, quality: <quality>. Avoid: <negative_prompt>.`
- Prompt final minimal 40 kata; jika kurang -> error.

### 6.4 Ukuran, batch, layout, mode

| Field | Aturan | Default |
|---|---|---|
| `width`, `height` | integer 64-4096 | 512 |
| `batch_count` | integer 1-16 | 1 |
| `layout` | `single` / `grid` | `grid` jika `rows`+`cols` ada, else `single` |
| `rows`, `cols` | 1-16; `rows*cols == batch_count`; hanya untuk `grid` | - |
| `output_mode` | `whole` / `split` | `whole` |
| `format` | `png` / `jpg` / `webp` | `png` |
| `model` | `nb/nanobanana-flash`, `nb/nanobanana-pro` | `nb/nanobanana-flash` |

### 6.5 Request ke router

`POST <base>/images/generations?response_format=binary`

Body:

```json
{
  "model": "<model>",
  "prompt": "<composed prompt>",
  "n": 1,
  "size": "auto",
  "quality": "auto",
  "background": "auto",
  "image_detail": "high",
  "output_format": "png|jpeg|webp",
  "watermark": true,
  "prompt_extend": true
}
```

- `layout=single`: panggil router `batch_count` kali (variasi ditambahkan ke prompt).
- `layout=grid`: 1 panggilan dengan instruksi sprite sheet `rows x cols`, tanpa border/teks.
- Respons binary atau JSON (`data[0].b64_json` / `data[0].url`).
- Format dideteksi dari magic bytes (PNG/JPEG/WebP/GIF), bukan dari ekstensi.

### 6.6 Pemrosesan

- `whole`: simpan resolusi asli, tanpa crop/resize.
- `split` + `single`: resize/crop cover center ke `width x height`, encode ke `format`.
- `split` + `grid`: potong sel `rows x cols`, tiap sel resize/crop ke `width x height`.
- Library: `sharp`.

### 6.7 Temp dan output

- Temp root: `NANOBANANA_IMAGE_TEMP_DIR` atau `D:\tmp\nanobanana-image` (Windows) / `<os tmpdir>/nanobanana-image`.
- Tiap run: `<temp root>/<timestamp>-<rand>/raw/`.
- File final di-move ke `output_dir`; jika beda drive, copy + unlink.
- Sukses -> folder temp run dihapus. Gagal -> folder temp disimpan dan path-nya disebut di error.
- `output_dir` wajib absolut; dibuat otomatis; tanpa fallback temp.

### 6.8 Penamaan dan manifest

- File: `<project>_<asset_type>_<timestamp>_<index>.<ext>`.
- Tidak pernah overwrite file lama (timestamp + index unik).
- Manifest: `manifest-<timestamp>.json` di `output_dir`.
- Isi manifest: `createdAt`, `request`, `domain`, `asset_category`, `project`, `asset_type`, `model`, `prompt`, `negative_prompt`, `width`, `height`, `batch_count`, `layout`, `rows`, `cols`, `output_mode`, `format`, `output_dir`, `folder_url`, `files[]`.

### 6.9 Output tool

Baris pertama: `Result folder: file:///.../`. Lalu `output_dir`, manifest path + URL, model, mode, prompt, dan daftar file: path Windows, URL `file://`, dimensi, ukuran byte, MIME. Tidak ada base64 di output.

## 7. Kebutuhan Non-Fungsional

- Node.js >= 18, ESM.
- Cross-platform (Windows, Linux, macOS).
- Timeout request default 180 detik.
- Error jelas untuk validasi, router down, HTTP non-2xx, respons bukan gambar, crop gagal.
- Satu file runtime `index.js`; dependency: `@modelcontextprotocol/sdk`, `zod`, `sharp`.

## 8. Alur Utama

```text
request + output_dir
  -> validasi Zod strict
  -> auto-fill field kosong
  -> rakit prompt (global -> spesifik -> detail) + Avoid
  -> cek >= 40 kata
  -> POST router
  -> sniff magic bytes
  -> tulis raw ke temp
  -> whole | split single | split grid (sharp)
  -> move final ke output_dir
  -> tulis manifest
  -> hapus temp (sukses)
  -> return folder URL + file path/URL + manifest
```

## 9. Penanganan Error

| Kasus | Perilaku |
|---|---|
| `output_dir` relatif/kosong | Error validasi |
| Field prompt di bawah minimum kata | Error validasi |
| Prompt final < 40 kata | Error validasi |
| `rows*cols != batch_count` | Error validasi |
| Key tidak ditemukan | Error dengan lokasi file yang dicek |
| Router down/timeout | Error berisi URL dan pesan |
| HTTP 401/400/500 | Error HTTP + snippet body |
| Respons bukan gambar | Error content-type + ukuran |
| Gagal crop/split | Error + folder temp dipertahankan |

## 10. Keamanan

- Key hanya dari env `NANOBANANA_IMAGE_API_KEY` atau file `NANOBANANA_IMAGE_KEY_FILE` (default `~/.config/opencode/9router-local.key`).
- Key tidak ditulis di source, config repo, argumen command, atau log.
- `.gitignore` memblokir `*.key`, `.env`, `manifest-*.json`.
- Key yang pernah bocor di chat wajib di-rotate.

## 11. Kriteria Penerimaan

1. `npm test` lulus.
2. `initialize` + `tools/list` menampilkan tool `generate_asset`.
3. Request + `output_dir` absolut menghasilkan file di folder itu + manifest.
4. Grid 2x2 + split 256x256 menghasilkan 4 file 256x256 PNG.
5. Single + split + webp + model `nb/nanobanana-pro` menghasilkan file webp sesuai ukuran.
6. `output_dir` relatif ditolak.
7. Temp run terhapus setelah sukses.
8. Output selalu memuat folder URL dan URL tiap file.

## 12. Roadmap

- State chain antar panggilan (iterasi prompt bertahap).
- Negative prompt sebagai field native jika router mendukung.
- Dukungan model gambar lain via env.
- Opsi watermark dan prompt_extend dari parameter.
