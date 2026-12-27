#!/bin/bash
# The movements with hands on the floor, with weights and arms alone, again and in order; after make.sh, in the same folder (needs its sol/stand.npz and out/stand.json). About two hours on one processor thread; what is there already is not solved again.
# usage: PY=python tools/motion/make_hands.sh folder
set -eo pipefail; export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1; T=$(cd "$(dirname "$0")"; pwd); mkdir -p "$1/sol" "$1/out"; cd "$1"; PY=${PY:-python3}; S=stand=sol/stand.npz
solve(){ n=$1; s=$2; shift 2; [ -f sol/$n.npz ] || { echo "== $n"; $PY -W ignore $T/$s "$@" | tail -n 1; }; }          # name, script, its arguments
solve pushup pushup.py 24 sol/pushup.npz iter=250
for i in "1 22" "5 30" "10 40"; do set -- $i; solve curl_$1 curl.py $1 $2 sol/curl_$1.npz $S iter=250; done
for i in down up; do solve $i floor.py $i sol/$i.npz $S pushup=sol/pushup.npz iter=250; done
$PY -W ignore $T/pushup.py save sol/pushup.npz out/pushup.json; for i in 1 5 10; do $PY -W ignore $T/curl.py save $i sol/curl_$i.npz out/curl_$i.json; done; for i in down up; do $PY -W ignore $T/floor.py save $i sol/$i.npz out/$i.json; done
$PY -W ignore $T/wave.py sol/wave.npz out/wave.json $S; for i in arms_up arms_out; do $PY -W ignore $T/layer.py $i out/$i.json $S; done
A="down pushup up curl_1 curl_5 curl_10 wave"
$PY -W ignore $T/test_moves.py out $A || true; $PY -W ignore $T/through.py out $A || true; $PY $T/pack.py $T/../../assets/motion out $A arms_up arms_out; node $T/test_clip.mjs $T/../../assets/motion out $A arms_up arms_out; for i in arms_up arms_out; do $PY -W ignore $T/test_hands.py $T/../../assets/motion $i walk; $PY -W ignore $T/through.py out $i+walk packed=$T/../../assets/motion; done
