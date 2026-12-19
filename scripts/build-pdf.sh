#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Pri bežnej kompilácii použije LaTeX predvolený text „Pracovná verzia“.
# GitHub Actions pri vydaní poskytne názov tagu v GITHUB_REF_NAME.
# Číslo verzie sa môže zmeniť aj bez zmeny zdrojových súborov.
latex_args=(-g -pdf -interaction=nonstopmode -halt-on-error -file-line-error
  -no-shell-escape -outdir=build)
if [[ "${GITHUB_REF_TYPE:-}" == "tag" ]]; then
  tag="${GITHUB_REF_NAME:?Chýba názov Git tagu.}"
  if [[ ! "$tag" =~ ^v[0-9]+(\.[0-9]+)*([+-][0-9A-Za-z.-]+)*$ ]]; then
    echo "Neplatný formát tagu vydania: $tag" >&2
    exit 1
  fi
  latex_args+=("-usepretex=\\def\\verzia{Verzia ${tag#v}}")
fi

mkdir -p build
latexmk "${latex_args[@]}" sprievodca_fo.tex

test -s build/sprievodca_fo.pdf
