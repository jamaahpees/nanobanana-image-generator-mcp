#!/usr/bin/env bash
# NanoBanana-Image-Generator MCP installer (Linux / macOS)
# Usage: curl -fsSL https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.sh | bash
set -euo pipefail

TARGET_DIR="${TARGET_DIR:-$HOME/.config/opencode/mcp/nanobanana-image}"
REPO_URL="${REPO_URL:-https://github.com/jamaahpees/nanobanana-image-generator-mcp.git}"
CONFIG_DIR="$HOME/.config/opencode"
KEY_FILE="$CONFIG_DIR/9router-local.key"

step() { printf '==> %s\n' "$1"; }

step "Checking Node.js >= 18"
command -v node >/dev/null 2>&1 || { echo "Node.js not found. Install Node.js >= 18 first."; exit 1; }
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then echo "Node.js >= 18 required."; exit 1; fi
command -v npm >/dev/null 2>&1 || { echo "npm not found."; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SOURCE_DIR=""
CLEANUP_DIR=""
if [ -f "$SCRIPT_DIR/index.js" ]; then
  SOURCE_DIR="$SCRIPT_DIR"
else
  CLEANUP_DIR="$(mktemp -d)"
  if command -v git >/dev/null 2>&1; then
    step "Cloning repository"
    git clone --depth 1 "$REPO_URL" "$CLEANUP_DIR/repo" >/dev/null
    SOURCE_DIR="$CLEANUP_DIR/repo"
  else
    step "Downloading repository archive"
    URL="https://github.com/jamaahpees/nanobanana-image-generator-mcp/archive/refs/heads/main.tar.gz"
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL "$URL" | tar -xz -C "$CLEANUP_DIR"
    elif command -v wget >/dev/null 2>&1; then
      wget -qO- "$URL" | tar -xz -C "$CLEANUP_DIR"
    else
      echo "Need git, curl, or wget."; exit 1
    fi
    SOURCE_DIR="$(find "$CLEANUP_DIR" -maxdepth 2 -name index.js -exec dirname {} \; | head -n 1)"
  fi
fi

step "Installing server files to $TARGET_DIR"
mkdir -p "$TARGET_DIR"
for f in index.js package.json package-lock.json README.md AGENTS.md LICENSE .env.example .gitignore; do
  [ -f "$SOURCE_DIR/$f" ] && cp "$SOURCE_DIR/$f" "$TARGET_DIR/$f"
done
for d in docs test; do
  if [ -d "$SOURCE_DIR/$d" ]; then
    rm -rf "$TARGET_DIR/$d"
    cp -R "$SOURCE_DIR/$d" "$TARGET_DIR/$d"
  fi
done

step "Installing production dependencies"
(cd "$TARGET_DIR" && npm ci --omit=dev --no-fund --no-audit)

mkdir -p "$CONFIG_DIR"
step "Configuring API key"
if [ -n "${NANOBANANA_IMAGE_API_KEY:-}" ]; then
  echo "Using NANOBANANA_IMAGE_API_KEY from environment (key file not touched)."
elif [ -f "$KEY_FILE" ]; then
  echo "Key file already exists: $KEY_FILE (kept)."
else
  printf 'Enter API key for the local router (input hidden): '
  IFS= read -rs KEY
  printf '\n'
  [ -n "$KEY" ] || { echo "Empty API key. Aborting."; exit 1; }
  umask 077
  printf '%s' "$KEY" > "$KEY_FILE"
  chmod 600 "$KEY_FILE"
  echo "Key written to $KEY_FILE"
fi

step "Registering MCP in opencode.jsonc"
node - "$TARGET_DIR/index.js" "$CONFIG_DIR/opencode.jsonc" <<'NODE'
const fs = require("fs");
const indexPath = process.argv[2];
const cfgPath = process.argv[3];
const snippet = `      "NanoBanana-Image-Generator": {\n        "type": "local",\n        "command": ["node", ${JSON.stringify(indexPath)}]\n      },`;
if (!fs.existsSync(cfgPath)) {
  console.log("opencode.jsonc not found. Add this under mcp.servers manually:\n" + snippet);
  process.exit(0);
}
const text = fs.readFileSync(cfgPath, "utf8");
if (text.includes('"NanoBanana-Image-Generator"')) {
  console.log("NanoBanana-Image-Generator already registered.");
  process.exit(0);
}
const m = /"servers"\s*:\s*\{/.exec(text);
if (!m) {
  console.log("Could not find mcp.servers block. Add this manually:\n" + snippet);
  process.exit(0);
}
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
const backup = `${cfgPath}.bak-${stamp}`;
fs.copyFileSync(cfgPath, backup);
const idx = m.index + m[0].length;
const next = text.slice(0, idx) + "\n" + snippet + text.slice(idx);
fs.writeFileSync(cfgPath, next, "utf8");
console.log(`Registered in ${cfgPath} (backup: ${backup})`);
NODE

step "Running stdio smoke test"
if [ -f "$TARGET_DIR/test/smoke.mjs" ]; then
  OUT="$(node "$TARGET_DIR/test/smoke.mjs" 2>&1)"
  if ! printf '%s' "$OUT" | grep -q "generate_asset"; then
    printf '%s\n' "$OUT"
    echo "Smoke test failed: tool generate_asset not listed."
    exit 1
  fi
  echo "Smoke test OK: tool generate_asset available."
fi

[ -n "$CLEANUP_DIR" ] && rm -rf "$CLEANUP_DIR"

echo ""
echo "Done. Restart opencode, then call MCP server 'NanoBanana-Image-Generator' tool 'generate_asset'."
echo 'Example: {"request":"icon landing page personal branding minimalis","output_dir":"/abs/path/assets/icons"}'
