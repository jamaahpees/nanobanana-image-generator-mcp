# NanoBanana-Image-Generator MCP installer (Windows PowerShell)
# Usage: irm https://raw.githubusercontent.com/jamaahpees/nanobanana-image-generator-mcp/main/install.ps1 | iex
param(
  [string]$TargetDir = (Join-Path $HOME ".config\opencode\mcp\nanobanana-image"),
  [string]$RepoUrl = "https://github.com/jamaahpees/nanobanana-image-generator-mcp.git",
  [switch]$SkipRegister,
  [switch]$SkipSmokeTest
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

Write-Step "Checking Node.js >= 18"
$nodeVersion = (& node --version 2>$null)
if (-not $nodeVersion) { throw "Node.js not found. Install Node.js >= 18 first." }
$major = [int]($nodeVersion.TrimStart("v").Split(".")[0])
if ($major -lt 18) { throw "Node.js >= 18 required, found $nodeVersion." }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "npm not found." }

$sourceDir = $null
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "index.js"))) {
  $sourceDir = $PSScriptRoot
} else {
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("gig-mcp-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  if (Get-Command git -ErrorAction SilentlyContinue) {
    Write-Step "Cloning repository"
    git clone --depth 1 $RepoUrl $tmp | Out-Null
    $sourceDir = $tmp
  } else {
    Write-Step "Downloading repository archive"
    $zip = Join-Path $tmp "repo.zip"
    Invoke-WebRequest -Uri "https://github.com/jamaahpees/nanobanana-image-generator-mcp/archive/refs/heads/main.zip" -OutFile $zip
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $sourceDir = (Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName "index.js") } | Select-Object -First 1).FullName
    if (-not $sourceDir) { throw "Could not locate index.js in downloaded archive." }
  }
}

Write-Step "Installing server files to $TargetDir"
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
foreach ($file in @("index.js", "package.json", "package-lock.json", "README.md", "AGENTS.md", "LICENSE", ".env.example", ".gitignore")) {
  $src = Join-Path $sourceDir $file
  if (Test-Path $src) { Copy-Item $src (Join-Path $TargetDir $file) -Force }
}
foreach ($dir in @("docs", "test")) {
  $src = Join-Path $sourceDir $dir
  if (Test-Path $src) {
    $dest = Join-Path $TargetDir $dir
    if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
    Copy-Item $src $dest -Recurse -Force
  }
}

Write-Step "Installing production dependencies"
Push-Location $TargetDir
try {
  npm ci --omit=dev --no-fund --no-audit
} finally {
  Pop-Location
}

$configDir = Join-Path $HOME ".config\opencode"
New-Item -ItemType Directory -Force -Path $configDir | Out-Null
$keyFile = Join-Path $configDir "9router-local.key"

Write-Step "Configuring API key"
if ($env:NANOBANANA_IMAGE_API_KEY -and $env:NANOBANANA_IMAGE_API_KEY.Trim()) {
  Write-Host "Using NANOBANANA_IMAGE_API_KEY from environment (key file not touched)."
} elseif (Test-Path $keyFile) {
  Write-Host "Key file already exists: $keyFile (kept)."
} else {
  $sec = Read-Host "Enter API key for the local router (input hidden)" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try {
    $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
  if (-not $key -or -not $key.Trim()) { throw "Empty API key. Aborting." }
  Set-Content -Path $keyFile -Value $key.Trim() -NoNewline -Encoding ascii
  Write-Host "Key written to $keyFile"
}

$entryPath = (Join-Path $TargetDir "index.js") -replace "\\", "\\"
$snippet = @"
      "NanoBanana-Image-Generator": {
        "type": "local",
        "command": ["node", "$entryPath"]
      }
"@

if (-not $SkipRegister) {
  Write-Step "Registering MCP in opencode.jsonc"
  $cfg = Join-Path $configDir "opencode.jsonc"
  if (-not (Test-Path $cfg)) {
    Write-Host "opencode.jsonc not found. Add this under mcp.servers manually:"
    Write-Host $snippet
  } else {
    $text = Get-Content $cfg -Raw
    if ($text -match '"NanoBanana-Image-Generator"') {
      Write-Host "NanoBanana-Image-Generator already registered."
    } else {
      $m = [regex]::Match($text, '"servers"\s*:\s*\{')
      if ($m.Success) {
        $backup = "$cfg.bak-" + (Get-Date -Format "yyyyMMdd-HHmmss")
        Copy-Item $cfg $backup
        $entry = "`n" + $snippet + ","
        $idx = $m.Index + $m.Length
        $newText = $text.Insert($idx, $entry)
        Set-Content -Path $cfg -Value $newText -Encoding utf8 -NoNewline
        Write-Host "Registered in $cfg (backup: $backup)"
      } else {
        Write-Host "Could not find mcp.servers block. Add this manually:"
        Write-Host $snippet
      }
    }
  }
}

if (-not $SkipSmokeTest) {
  Write-Step "Running stdio smoke test"
  $smoke = Join-Path $TargetDir "test\smoke.mjs"
  if (Test-Path $smoke) {
    $out = & node $smoke 2>&1 | Out-String
    if ($out -notmatch "generate_asset") {
      Write-Host $out
      throw "Smoke test failed: tool generate_asset not listed."
    }
    Write-Host "Smoke test OK: tool generate_asset available."
  }
}

if ($sourceDir -and ($sourceDir -ne $PSScriptRoot)) {
  Remove-Item $sourceDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "Done. Restart opencode, then call MCP server 'NanoBanana-Image-Generator' tool 'generate_asset'." -ForegroundColor Green
Write-Host "Example arguments: {`"request`":`"icon landing page personal branding minimalis`",`"output_dir`":`"C:\\project\\brand\\assets\\icons`"}"
