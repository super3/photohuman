#!/bin/bash
# The whole way from the source to assets/anatomy, about ten minutes. Before: ANATOMY_WORK=<folder>, with github.com/Charleeh/ecorche in $ANATOMY_WORK/src/ecorche; pip install numpy scipy numba opencv-python-headless fast-simplification; npm install meshoptimizer, and MESHOPT=<path of its index.js> if node does not find it.
# build.sh [first step]: source bones left fit fibres fields reduce pack follow tuck
set -e; cd "$(dirname "$0")"; mkdir -p "$ANATOMY_WORK/out" "$ANATOMY_WORK/web"; on=; from=${1:-source}; PY=${PYTHON:-python3}
step() { [ "$1" = "$from" ] && on=1; [ -n "$on" ] || return 0; echo "== $1"; shift; "$@"; }
pack() { $PY export.py; node pack.mjs; }
follow() { rm -f "$ANATOMY_WORK"/out/follow.u8 "$ANATOMY_WORK"/out/tuck.f32; node pack.mjs; node follow.mjs; node pack.mjs; }
tuck() { rm -f "$ANATOMY_WORK"/out/tuck.f32; node pack.mjs; node tuck.mjs 2; node pack.mjs; }
step source $PY source.py; step bones $PY bones.py; step left $PY left.py; step fit $PY fit.py; step fibres $PY fibres.py; step fields $PY fields.py; step reduce $PY reduce.py; step pack pack; step follow follow; step tuck tuck
echo "look at it, then: cp \$ANATOMY_WORK/web/anatomy.{json,bin.gz} assets/anatomy/ && node tools/test_anatomy.mjs"
