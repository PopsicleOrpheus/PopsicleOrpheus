#!/usr/bin/env bash
# Builds llama-server (llama.cpp) for Popsicle's local model, as a Tauri
# sidecar: src-tauri/binaries/llama-server-<target>. Static, Metal shaders
# embedded, no CPU-specific instructions (runs on every Apple Silicon Mac).
# Skips the build when the binary is already there; --force rebuilds.
set -euo pipefail

TAG="v0.9.0"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/.build/llama.cpp-$TAG"
TARGET="$(rustc -vV | sed -n 's/^host: //p')"
OUT="$ROOT/src-tauri/binaries/llama-server-$TARGET"

# Executable by every user of the Mac, not only by whoever built it: the
# bundle keeps these bits, and an app in /Applications is shared (with
# rwx------ the local model failed with "Permission denied" for the others).
if [ -x "$OUT" ] && [ "${1:-}" != "--force" ]; then
  chmod 755 "$OUT"
  exit 0
fi

if [ ! -d "$SRC" ]; then
  echo "Fetching llama.cpp $TAG..."
  mkdir -p "$ROOT/.build"
  git clone --quiet --depth 1 --branch "$TAG" https://github.com/ggml-org/llama.cpp "$SRC"
fi

echo "Building llama-server (a few minutes the first time)..."
# No embedded web UI: the app runs it with --no-webui. Left on, llama.cpp
# downloads the newest UI from Hugging Face, which v0.9.0 no longer accepts.
rm -rf "$SRC/build/tools/ui/dist"
cmake -S "$SRC" -B "$SRC/build" \
  -DLLAMA_BUILD_UI=OFF \
  -DLLAMA_USE_PREBUILT_UI=OFF \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_DEPLOYMENT_TARGET=13.0 \
  -DBUILD_SHARED_LIBS=OFF \
  -DGGML_NATIVE=OFF \
  -DGGML_METAL=ON \
  -DGGML_METAL_EMBED_LIBRARY=ON \
  -DLLAMA_CURL=OFF \
  -DLLAMA_OPENSSL=OFF \
  -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_BUILD_SERVER=ON >/dev/null
cmake --build "$SRC/build" --target llama-server -j "$(sysctl -n hw.ncpu)" >/dev/null

mkdir -p "$(dirname "$OUT")"
cp "$SRC/build/bin/llama-server" "$OUT"
chmod 755 "$OUT"
echo "llama-server ready: $OUT"
