# Prehliadač Sprievodcu FO

Rozhranie je v `website/index.html`, štýly v `website/style.css` a správanie prehliadača v `website/viewer.js`. Príkazy spúšťajte z koreňového priečinka repozitára.

Pri prvom otvorení sa zobrazí titulná strana. Pri ďalšej návšteve si prehliadač pre každú verziu pamätá stranu aj polohu na nej. Priamy odkaz na stranu (`#page=14`) alebo časť dokumentu (napríklad `#dest=toc` pre obsah) má prednosť pred uloženou polohou aj pri obnovení stránky.

## Lokálny vývoj

Ak už máte skompilované PDF aj PDF.js, spustite

```sh
python3 scripts/build-viewer.py --serve
```

Server otvorí [lokálny náhľad](http://127.0.0.1:8000/) v predvolenom prehliadači. Po uložení HTML, CSS alebo JavaScriptu sa stránka sama obnoví. Zmeny v LaTeXu skompilujte v druhom termináli príkazom `bash scripts/build-pdf.sh`. Stránka sa obnoví aj po zmene PDF.

Server zastavíte klávesmi Ctrl+C. Ak je port obsadený, pridajte napríklad `--port 8080`. Prepínač `--no-open` vypne automatické otvorenie karty.

### Prvé spustenie po naklonovaní

Potrebujete Python 3.9 alebo novší, Node.js 24 s npm a na kompiláciu dokumentu LaTeX s nástrojom latexmk.

```sh
bash scripts/build-pdf.sh
python3 scripts/build-viewer.py --install-pdfjs --serve
```

Prepínač `--install-pdfjs` nainštaluje konkrétnu verziu balíka `pdfjs-dist` do `build/node_modules/`. Pri ďalšom spustení ho môžete vynechať. Bez tohto prepínača majú prednosť vlastné súbory `build/pdfjs/pdf.mjs` a `build/pdfjs/pdf.worker.mjs` z rovnakej verzie PDF.js, ak sú k dispozícii.

## Výstupy

| Príkaz | Výsledok |
| --- | --- |
| `python3 scripts/build-viewer.py` | Jeden súbor `dist/preview.html` s vloženým PDF a PDF.js, ktorý funguje aj bez internetu. |
| `python3 scripts/build-viewer.py --pages` | Statický web v `dist/pages/` so samostatným PDF, CSS a JavaScriptom. |

Git ignoruje `build/` aj `dist/`. Pri lokálnom zostavení číslo v lište odkazuje na posledný dostupný tag zdrojov. Na zverejnenom webe je to tag vydania, z ktorého pochádza PDF.

## GitHub Pages

V repozitári na GitHube otvorte **Settings → Pages → Build and deployment** a ako **Source** vyberte **GitHub Actions**. Ak má prostredie `github-pages` obmedzené nasadenia, povoľte vetvu `main` aj tagy `v*`.

- Push zmien v `website/`, `scripts/build-viewer.py` alebo `.github/workflows/pages.yml` do `main` spustí nasadenie webu s PDF z najnovšieho stabilného vydania.
- Samotné zmeny dokumentu v `main` spustia kontrolnú kompiláciu. Verejné PDF zostane nezmenené.
- Po úspešnom vydaní tagu `v*` spustí `distribution.yml` aj nasadenie webu.
- Pri pull requeste do `main` sa skontroluje kompilácia PDF a zostavenie webu bez publikovania.

Na ručné nasadenie vyberte **Actions → Sprievodca FO – GitHub Pages → Run workflow** a vetvu `main`. Nasadenie vždy používa prehliadač z `main` a súbor `sprievodca_fo.pdf` z vydania označeného na GitHube ako **Latest**. Ak vydanie alebo súbor chýba, nasadenie sa zastaví a zverejnený web zostane nezmenený.
