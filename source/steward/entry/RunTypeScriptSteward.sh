#!/bin/sh
# Run from the project root with its TypeScript entry as the first argument.
# A proof step can write caches, so the judge always loads from the checkout.
set -eu
if [ "$#" -eq 0 ]; then
    echo "usage: RunTypeScriptSteward.sh <entry> [arguments...]" >&2
    exit 2
fi
unset NODE_COMPILE_CACHE
export TSX_DISABLE_CACHE=1
if ! command -v node > /dev/null 2>&1; then
    echo "steward: no node on PATH to run the steward with, the box's gap" >&2
    exit 75
fi
if [ ! -f node_modules/tsx/package.json ]; then
    echo "steward: the tree holds no node_modules/tsx, so it isn't installed, the box's gap" >&2
    exit 75
fi
exec node --import tsx "$@"
