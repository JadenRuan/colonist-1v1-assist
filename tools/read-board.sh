#!/bin/bash
# Reads the board off a screenshot with the extension's board reader and
# prints the result, for tuning src/boardreader.js on real screenshots.
#
#   tools/read-board.sh shot.png [image pixels per CSS pixel] [expected board text]
#
# macOS only (uses sips to convert the image). Keep real Colonist screenshots
# out of the repo, they're Colonist's artwork.
set -eu
cd "$(dirname "$0")/.."
IMG="$1"; shift
TMP="$(mktemp -d "${TMPDIR:-/tmp}/read-board.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
sips -s format bmp "$IMG" --out "$TMP/shot.bmp" >/dev/null
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
"$JSC" tools/read-board.js -- "$TMP/shot.bmp" "$@"
