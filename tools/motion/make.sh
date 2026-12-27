#!/bin/bash
# All movements again, in order: solve, export, test, pack. A few hours on one processor thread; what is already in the folder is not solved again.
# usage: PY=python tools/motion/make.sh folder      PY: a Python with casadi (IPOPT inside), numpy and scipy. Needs 1.5 GB of memory.
set -eo pipefail; export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1; T=$(cd "$(dirname "$0")"; pwd); mkdir -p "$1/sol" "$1/out"; cd "$1"; PY=${PY:-python3}
solve(){ n=$1; shift; [ -f sol/$n.npz ] || { echo "== $n"; s=$1; k=$2; shift 2; $PY -W ignore $T/$s $k sol/$n.npz "$@" | tail -n 1; }; }          # name, script, kind and intervals, older solution to start from, keys
# standing first: every single movement begins and ends in it
solve stand spot.py "stand 1" track=.003
# walking: from nothing and rough, then fine; the other speeds start from this one
solve walk_1 walk.py 16 speed=1.13 half=.036 vol=0 iter=400
solve walk walk.py 20 sol/walk_1.npz speed=1.13 rate=5 jerk=.04 vt=.03 half=.036 mu=1e-2
solve walk_slow walk.py 20 sol/walk.npz speed=.8 rate=5 jerk=.04 vt=.03 half=.036 mu=1e-2
solve walk_fast walk.py 20 sol/walk.npz speed=1.5 rate=5.5 jerk=.05 vt=.02 skid=.15 sink=.40 toes=.47 half=.036 mu=1e-2
# running; how the arms go stands in data/run_arms.json. To work it out again: arms.py out/run.json 2.64 out/run_slow.json 2.2 out/run_fast.json 3.2
solve run_1 walk.py 16 speed=2.64 run=1 vol=0 iter=400
solve run_2 walk.py 18 sol/run_1.npz speed=2.64 run=1 vt=.05 mu=1e-2 iter=250
for i in "run sol/run_2.npz 2.64" "run_slow sol/run.npz 2.2" "run_fast sol/run.npz 3.2"; do set -- $i; solve $1 walk.py 20 $2 speed=$3 run=1 vt=.012 skid=6 jerk=.007 gap=0 mu=1e-2 iter=250; done
# squat; its way in and out join it
S=stand=sol/stand.npz
solve squat_1 spot.py "squat 15" $S vol=0 iter=300
solve squat spot.py "squat 15" sol/squat_1.npz $S mu=1e-2 track=.1
solve squat_in spot.py "squat_in 5" $S squat=sol/squat.npz iter=300
solve squat_out spot.py "squat_out 8" $S squat=sol/squat.npz iter=300
# jump
solve jump_1 spot.py "jump 0" $S vol=0 iter=400
solve jump spot.py "jump 0" sol/jump_1.npz $S mu=1e-2 track=.05 skid=6 iter=250
# side bend: half of it, the other half is its mirror image
solve side_1 side.py "side 15" $S vol=0 iter=300
solve side side.py "side 15" sol/side_1.npz $S mu=1e-2 track=.1 iter=250
for i in side_in side_out_right side_out_left; do solve $i side.py "$i 0" $S side=sol/side.npz vol=0 iter=300; done
# full files (60 pictures a second), tests, files for the app
for i in "stand Stand loop" "walk_slow Walk_slowly loop" "walk Walk loop" "walk_fast Walk_fast loop" "run_slow Run_slowly loop" "run Run loop" "run_fast Run_fast loop" "squat_in Squat,_way_in" "squat Squat loop" "squat_out Squat,_way_out" "jump Jump loop" "side_in Side_bend,_way_in" "side Side_bend loop" "side_out_right Side_bend,_way_out" "side_out_left Side_bend,_way_out"; do set -- $i; $PY -W ignore $T/export.py sol/$1.npz out/$1.json "${2//_/ }" 60 $3; done
A="stand walk_slow walk walk_fast run_slow run run_fast squat_in squat squat_out jump side_in side side_out_right side_out_left"
$PY $T/test_moves.py out $A || true; $PY -W ignore $T/through.py out $A || true; $PY $T/pack.py $T/../../assets/motion out $A; node $T/test_clip.mjs $T/../../assets/motion out $A
