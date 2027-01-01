#!/bin/sh
# Compile un document LaTeX dans un conteneur et dépose le PDF à côté de la source.
# sh rapport/compiler.sh [rapport/rapport.tex]
set -e
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
SOURCE=${1:-rapport/rapport.tex}
NOM=$(basename "$SOURCE" .tex)
docker image inspect diplomes-latex >/dev/null 2>&1 || docker build -t diplomes-latex rapport
docker run --rm -v "$(pwd -W 2>/dev/null || pwd):/projet" -w "/projet/$(dirname "$SOURCE")" -e BIBINPUTS=/projet/rapport: diplomes-latex sh -c "
  latexmk -pdf -interaction=nonstopmode -halt-on-error -outdir=/tmp/sortie $NOM.tex > /tmp/latex.txt 2>&1 || { tail -40 /tmp/latex.txt; exit 1; }
  grep -hE 'Warning.*(undefined|multiply)|Overfull .hbox \([0-9]{2,}' /tmp/sortie/$NOM.log || true
  cp /tmp/sortie/$NOM.pdf ."
echo "$(dirname "$SOURCE")/$NOM.pdf"
