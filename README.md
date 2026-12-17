# CiteGuard — check every reference before you submit

> **Flags fabricated, mismatched and retracted references while your full text stays in your browser.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-3730A3?style=flat-square)](https://hteker853-source.github.io/citeguard/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY%20HACKS%202026-Responsible%20AI-DC2626?style=flat-square)](https://slayy-hacks.devpost.com/)

---

## 1. The Problem: Hallucinated Citations & Retracted Science

As students, researchers, and journalists increasingly rely on AI writing assistants, **fabricated academic citations ("citation hallucinations")** and **unflagged retracted papers** have become an epidemic across university assignments, thesis drafts, and peer-reviewed submissions.

---

## 2. What it does

Paste a manuscript or reference list, or drop PDF, DOCX, BibTeX, TXT or MD files. Each reference is looked up by DOI or title in Crossref and OpenAlex and labelled:

| Label | Meaning |
|---|---|
| Verified | A record exists and title, authors listed, year and volume agree |
| Mismatch | A record exists but a detail differs |
| Likely fabricated | Neither registry has it, or the DOI belongs to a different work |
| Not found in Crossref | OpenAlex could not be searched, so preprints and books were not covered |
| Retracted | The work is flagged retracted, or Crossref holds a retraction notice for it |
| Could not check | The registries did not answer; retry is offered |

Reports export as CSV, Markdown, JSON, print/PDF, or a BibTeX file of the verified entries.

![Start](docs/screenshots/01_start.png)

References are read in six styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago) and BibTeX, from pasted text or PDF, DOCX, BibTeX, TXT and MD files. Before sending anything, the app lists the references it detected and exactly what will be sent.

**What leaves your device:** your files and full text stay in the browser. For each reference only its title, first author and DOI are sent to Crossref and OpenAlex.

## 3. Evaluation

![Report](docs/screenshots/02_report.png)

**Data.** `eval/styles.json`: 120 real references drawn at random from Crossref journal articles (2000 onward) and formatted by the publishers' own metadata in six styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago); 96 of them with one field corrupted (year, first author, one co-author, or one title word); 50 retracted works from Crossref's retraction notices. `eval/fabricated_styles.json`: 197 references invented by an open model (Qwen2.5-7B-Instruct, run on Colab) in the same six styles, after removing 22 whose title exists in Crossref. Dev and test halves contain different works. Checks were developed on the dev half; the test half was run **once**, through the same code as the app.

| Held-out test | Result | 95% CI |
|---|---|---|
| Real references marked Verified | 58/60 (96.7%) | 88.6–99.1 |
| Real references wrongly called missing | 2/60 (3.3%) | 0.9–11.4 |
| Corrupted references not marked Verified | 47/48 (97.9%) | 89.1–99.6 |
| …by kind: year 12/12, first author 12/12, one title word 12/12, co-author 11/12 | | |
| Retracted works marked Retracted | 24/25 (96.0%) | 80.5–99.3 |
| Invented references not marked Verified | 100/102 (98.0%) | 93.1–99.5 |
| Baseline: accept if title matches Crossref's top hit, corrupted set | 13/48 flagged (27.1%) | 16.6–41.0 |

"Corrupted flagged" counts any status other than Verified, so it must be read together with the first row: a tool that flags everything would score 100% there and 0% on real references. Real references verified, per style: APA 10/10, IEEE 10/10, Harvard 10/10, Chicago 10/10, Vancouver 9/10, MLA 9/10. All 60 real references were split into entries and parsed.

**What the misses were.** The 2 real references called missing have non-Latin titles (Arabic, accented Spanish title with a year in brackets), which title matching does not yet handle. The 2 "invented" references marked Verified are real papers the model recalled correctly (LeCun, Bengio and Hinton, *Deep learning*; Chen et al. 2011), which the tool rightly verified; they are counted as misses and not relabelled. The 1 corrupted miss changed a co-author on a two-author paper. The 1 retracted miss is a record whose DOI resolves to the notice, not the paper.

**Claim check** (optional in-browser model, `Xenova/nli-deberta-v3-xsmall`, ~90 MB): 120 held-out pairs of a claim sentence and a paper abstract, run through the app's own code in headless Chromium and Node on Colab (weights are never downloaded to the author's server). The check flags a sentence when an abstract sentence contradicts it and none entails it.
- Sentence rewritten to state the opposite finding: flagged 34/40.
- Correct sentence: flagged 2/40 (false alarm). On two well-known papers tried by hand it also raised a false alarm once.
- Sentence paired with a paper from the wrong source: flagged 5/40.

It never changes a reference's status. The topic-match percentage shown on each card compares your sentence with the abstract; it detects wrong sources (40/40 on test pairs) but not reversed findings (1/40).

**Caveats.** Test references come from Crossref metadata formatted by Crossref, so scanned or hand-typed lists with typos are not measured. OpenAlex title search was over its daily budget, so results use Crossref search plus DOI lookups. The earlier 283-reference APA-only set (`eval/results_test.json`) was seen by an independent reviewer and is kept for history only. Everything under `eval/` reproduces the numbers:

```bash
python3 eval/collect_styles.py && python3 eval/filter_fabricated_styles.py
npx esbuild eval/run_styles.ts --bundle --platform=node --format=esm --outfile=eval/out/styles.mjs
node eval/out/styles.mjs test
node --test tests/out/p.mjs        # parser and matching unit tests (14)
```

## 4. Architecture

```mermaid
flowchart LR
    U["Your browser"] --> P["File and reference parser<br/>PDF.js · Mammoth · BibTeX"]
    P -->|title, first author, DOI| CR["Crossref"]
    P -->|DOI, title| OA["OpenAlex"]
    CR & OA --> M["Matching rules and retraction checks"]
    M --> R["Report and exports"]
    P -.->|claim sentence, stays local| T["Topic match<br/>word overlap or MiniLM"]
    T --> R
```

## 5. Limits

Books, reports, theses and very new papers are often missing from both registries. Crossref allows about one title search per second, so long lists take a while. Every flag is a prompt to check by hand, not a verdict.

## 6. Local Setup

```bash
git clone https://github.com/hteker853-source/citeguard.git
cd citeguard
npm install
npm run dev       # Local development server
npm run build     # Static production bundle
```

---

## License

MIT © 2026 Halil Teker
