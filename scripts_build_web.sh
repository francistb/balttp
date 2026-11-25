#!/usr/bin/env bash
# Builds client/zelda3.{js,wasm,data}: zelda3 (vendor/zelda3 + web/zelda3-rando.patch) and web/rando.c, compiled to
# WebAssembly with Emscripten. The patched sources live in build/z3 (vendor/zelda3 itself stays untouched).
#
#   ./scripts_build_web.sh             rebuild build/z3 from vendor/zelda3 + the patch, then compile
#   BALTTP_KEEP_SRC=1 ./scripts_build_web.sh   compile build/z3 as it is (use while editing zelda3; then run
#                                      ./scripts_save_patch.sh to turn your edits back into the patch)
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f vendor/zelda3/src/main.c ]; then
  echo "vendor/zelda3 is empty. Run: git submodule update --init" >&2
  exit 1
fi

if [ -z "${BALTTP_KEEP_SRC:-}" ]; then
  mkdir -p build
  tmp=$(mktemp -d)
  git -C vendor/zelda3 archive HEAD | tar -x -C "$tmp"
  rsync -a --delete "$tmp/" build/z3-orig/
  rsync -a --delete build/z3-orig/ build/z3/
  patch -p1 -d build/z3 < web/zelda3-rando.patch > /dev/null
fi

Z=build/z3
SRCS=$(ls $Z/src/*.c $Z/snes/*.c | grep -v '/opengl.c$' | grep -v '/glsl_shader.c$')
emcc -O2 -I$Z -DSYSTEM_VOLUME_MIXER_AVAILABLE=0 -Wno-everything \
  $SRCS $Z/third_party/opus-1.3.1-stripped/opus_decoder_amalgam.c web/stubs.c web/rando.c \
  -sUSE_SDL=2 -sASYNCIFY -sALLOW_MEMORY_GROWTH -sINVOKE_RUN=0 -sFORCE_FILESYSTEM \
  -lidbfs.js -sEXPORTED_RUNTIME_METHODS=callMain,FS,IDBFS,ccall,HEAPU16 -sEXIT_RUNTIME=0 \
  --preload-file web/zelda3.ini@/zelda3.ini \
  -o client/zelda3.js
ls -l client/zelda3.*
