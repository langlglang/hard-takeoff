#!/bin/sh
# tune.sh cfgname [n] : run the reference panel against cfg/<name>.json
n=${2:-60}
node run.js --cfg cfg/$1.json --pol sensible,tdonly,casual,td_noDetect,taps0,taps100,td_nofire --n $n --jobs 22 --out out/$1.json
