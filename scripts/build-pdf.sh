#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

mkdir -p build
latexmk -pdf -interaction=nonstopmode -halt-on-error -file-line-error \
  -no-shell-escape -outdir=build sprievodca_fo.tex

test -s build/sprievodca_fo.pdf
