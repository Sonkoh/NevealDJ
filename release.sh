#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$ROOT_DIR/dist"
STAGE_DIR="$DIST_DIR/stage/app"

cleanup() {
  echo "==> Cleaning up release artifacts due to failure..."
  rm -rf "$DIST_DIR/stage"
  rm -rf "$DIST_DIR"/NevealDJ*
}
trap cleanup ERR

echo "==> Checking requirements..."
command -v node >/dev/null 2>&1 || { echo "Node.js is required"; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required"; exit 1; }
command -v npx >/dev/null 2>&1 || { echo "npx is required"; exit 1; }
command -v rsync >/dev/null 2>&1 || { echo "rsync is required"; exit 1; }

PACKAGER="@electron/packager"
if ! npx --yes $PACKAGER --version >/dev/null 2>&1; then
  echo "$PACKAGER not found, installing locally..."
  cd "$ROOT_DIR/ui"
  npm install $PACKAGER --save-dev
fi

echo "==> Cleaning dist..."
rm -rf "$DIST_DIR"
mkdir -p "$STAGE_DIR"

echo "==> Building sound_engine (release)…"
cd "$ROOT_DIR/sound_engine"
npm run build

echo "==> Building lighting_engine (release)…"
cd "$ROOT_DIR/lighting_engine"
npm run build

echo "==> Building UI (vite)…"
cd "$ROOT_DIR/ui"
npm install
npm run build

echo "==> Staging app files..."
# Copy UI sources (minus node_modules)
rsync -a "$ROOT_DIR/ui/" "$STAGE_DIR/" \
  --exclude "node_modules" \
  --exclude ".git" \
  --exclude ".DS_Store" \
  --exclude "dist"
# Copy built UI dist
mkdir -p "$STAGE_DIR/dist"
cp -R "$ROOT_DIR/ui/dist/" "$STAGE_DIR/dist/"

# Copy sound_engine (native addon + js wrapper), exclude build artifacts
rsync -a "$ROOT_DIR/sound_engine/" "$STAGE_DIR/sound_engine/" \
  --exclude "target" \
  --exclude "node_modules" \
  --exclude ".git" \
  --exclude ".DS_Store"

# Copy lighting_engine (native addon + js wrapper), exclude build artifacts
rsync -a "$ROOT_DIR/lighting_engine/" "$STAGE_DIR/lighting_engine/" \
  --exclude "target" \
  --exclude "node_modules" \
  --exclude ".git" \
  --exclude ".DS_Store"

# Ensure package.json has a main entrypoint
UI_PKG="$ROOT_DIR/ui/package.json"
if [ -f "$UI_PKG" ]; then
  node -e "const fs=require('fs');const pkg=JSON.parse(fs.readFileSync('$UI_PKG','utf8'));pkg.main=pkg.main||'main.js';pkg.name=pkg.name||'nevealdj';pkg.version=pkg.version||'0.0.1';delete pkg.scripts;delete pkg.devDependencies;fs.writeFileSync('$STAGE_DIR/package.json', JSON.stringify(pkg,null,2));"
fi

# Patch endpoints require path in staging to use local sound_engine
ENDPOINTS="$STAGE_DIR/endpoints.js"
if [ -f "$ENDPOINTS" ]; then
  perl -pi -e "s#\\.\\.\\/sound_engine#\\.\\/sound_engine#g" "$ENDPOINTS"
  perl -pi -e "s#\\.\\.\\/lighting_engine#\\.\\/lighting_engine#g" "$ENDPOINTS"
fi

echo "==> Packaging Electron app..."
cd "$STAGE_DIR"
echo "Select target (app=macOS, exe=Windows, linux=Linux): "
read -r TARGET
case "$TARGET" in
  app)
    PLATFORM="darwin"
    ARCH="arm64"
    ;;
  exe)
    PLATFORM="win32"
    ARCH="x64"
    ;;
  linux)
    PLATFORM="linux"
    ARCH="x64"
    ;;
  *)
    echo "Unknown target, defaulting to current platform"
    PLATFORM="$(uname | tr '[:upper:]' '[:lower:]')"
    ARCH="$(uname -m)"
    ;;
esac

# Ensure electron is available in the staged app node_modules for packaging
if [ ! -d "$STAGE_DIR/node_modules/electron" ]; then
  echo "Installing electron in staged app (for packaging)..."
  npm install --no-save electron@39.2.6
fi

npx --yes @electron/packager . NevealDJ --out="$DIST_DIR" --overwrite --electron-version=39.2.6 --platform="$PLATFORM" --arch="$ARCH"

echo "==> Done. Executable bundle(s) in dist/"
