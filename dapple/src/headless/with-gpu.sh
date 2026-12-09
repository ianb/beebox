#!/bin/sh
# with-gpu.sh <cmd…>: run a GPU-heavy command (the CLI, the GPU tests, the
# examples check) under a machine-wide GPU lock when one exists, so it does
# not overlap other heavy GPU work on the same machine.
#
# The lock is whatever executable DAPPLE_GPU_WRAPPER names (run as
# `<wrapper> <cmd…>`). Unset, a checkout inside the beebox monorepo uses the
# monorepo's bin/with-gpu; anywhere else the command runs directly. `exec`
# hands the process over, so a terminal's signal reaches the lock holder once.
lock="${DAPPLE_GPU_WRAPPER:-}"
monorepo="$(dirname "$0")/../../../bin/with-gpu"
if [ -z "$lock" ] && [ -x "$monorepo" ]; then lock="$monorepo"; fi
if [ -n "$lock" ]; then exec "$lock" "$@"; fi
exec "$@"
