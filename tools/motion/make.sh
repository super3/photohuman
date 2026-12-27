#!/bin/bash
# All movements again, in order: solve, export, test, pack. A few hours on one processor thread; what is already in the folder is not solved again.
# usage: PY=python tools/motion/make.sh folder      PY: a Python with casadi (IPOPT inside), numpy and scipy. Needs 1.5 GB of memory.
set -e; export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1; T=$(cd "$(dirname "$0")"; pwd); mkdir -p "$1/sol" "$1/out"; cd "$1"; PY=${PY:-python3}
solve(){ n=$1; shift; [ -f sol/$n.npz ] || { echo "== $n"; s=$1; k=$2; shift 2; $PY -W ignore $T/$s $k sol/$n.npz "$@" | tail -n 1; }; }          # name, script, kind and intervals, older solution to start from, keys
