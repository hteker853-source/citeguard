# CiteGuard — check every reference before you submit

> **Flags fabricated, mismatched and retracted references while your full text stays in your browser.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-3730A3?style=flat-square)](https://hteker853-source.github.io/citeguard/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY%20HACKS%202026-Responsible%20AI-DC2626?style=flat-square)](https://slayy-hacks.devpost.com/)

---

## 1. The Problem: Hallucinated Citations & Retracted Science

As students, researchers, and journalists increasingly rely on AI writing assistants, **fabricated academic citations ("citation hallucinations")** and **unflagged retracted papers** have become a recurring problem in student and research writing, thesis drafts, and peer-reviewed submissions.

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

**Data.** `eval/styles.json`: 120 real references drawn at random from Crossref journal articles (2000 onward) and formatted by the publishers' own metadata in six styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago); 96 of them with one field corrupted (year, first author, one co-author, or one title word); 50 retracted works from Crossref's retraction notices. `eval/fabricated_styles.json`: 195 references invented by an open model (Qwen2.5-7B-Instruct, run on Colab) in the same six styles, after removing 22 whose title exists in Crossref. Dev and test halves contain different works. Checks were developed on the dev half; the test half was run **twice** (code fixes in between, driven only by dev-half failures; see the history below), through the same code as the app.

| Held-out test | Result | 95% CI |
|---|---|---|
| Real references marked Verified | 60/60 (100%) | 94.0–100 |
| Real references wrongly called missing | 0/60 | 0–6.0 |
| Corrupted references not marked Verified | 46/48 (95.8%) | 86.0–98.8 |
| …by kind: year 12/12, first author 12/12, one title word 12/12, co-author 10/12 | | |
| Retracted works marked Retracted | 24/25 (96.0%) | 80.5–99.3 |
| Invented references not marked Verified | 99/100 (99.0%) | 94.6–99.8 |
| Baseline: accept if title matches Crossref's top hit, corrupted set | 16/48 flagged (33.3%) | 21.7–47.5 |
| Baseline: same rule on real references | 41/60 accepted (68.3%) | 55.8–78.7 |

"Corrupted flagged" counts any status other than Verified, so read it together with the first row: a tool that flags everything would score 100% there and 0% on real references. Real references verified, per style: 10/10 in each of APA, IEEE, Vancouver, Harvard, MLA and Chicago. All 60 real references were split into entries and parsed.

**What the misses were.** Corrupted: two papers where only one co-author's surname was changed (one APA, one IEEE). Retracted: one record whose DOI resolves to a different record than the retraction notice. Invented: one entry is a real, well-known book the model recalled (Bishop, *Pattern Recognition and Machine Learning*); the tool verified it and it is counted as a miss.

**History of this test set, for honesty.** The test half was run twice, with code fixes in between; the fixes (Unicode titles, Vancouver edge cases, script-mismatch rule) were prompted by failures seen in the first test run and then checked on the development half, so the second-run numbers above are optimistic; a fresh third split is the proper check and has not been run. First run (earlier code): real 58/60, corrupted 47/48, retracted 24/25, invented 100/102. Two of the 102 "invented" items (LeCun et al., *Deep learning*; Chen et al. 2011) turned out to be real papers; that is a **label error in the data set, not a code error**, and they were moved to `eval/fabricated_excluded_real.json` before the final run. The Bishop book was found the same way after the final run and was left in, to avoid adjusting labels on the test half. Fixes between runs: non-Latin titles (Unicode-aware title normalisation, which removed the two "wrongly missing" Arabic and Spanish cases), Vancouver references with a bracketed year in the title, Vancouver initials with a lowercase letter ("VYu"), and a rule that a record spelled in another script cannot contradict a Latin spelling. Earlier code, first run: `eval/results_styles_test_run1_old_code.json`.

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
node --test tests/out/p.mjs        # parser and matching unit tests (18)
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

## Security & Privacy (checked 2026-12-17)

- **Dependencies:** `npm audit` reports 0 vulnerabilities (production and dev).
- **Headers:** GitHub Pages cannot set HTTP headers, so the page ships a Content-Security-Policy `<meta>` (scripts only from this site, jsDelivr and cdnjs; network only to Crossref, OpenAlex, jsDelivr, cdnjs and Hugging Face; no frames, no forms, no plugins) and `referrer: no-referrer`. It was tested with a lookup run and produced no CSP violations.
- **What leaves your device:** your files and full text do not. Per reference: title, first author and DOI go to Crossref and OpenAlex. The optional models are downloaded from jsDelivr and Hugging Face once; those hosts see your IP address.
- **Secrets:** the repository history was scanned with a key/token pattern search: no findings. No API keys are used; the registries are public.
- **Accessibility:** axe-core (WCAG 2.0 to 2.2 A and AA) found 0 violations on the live start page (1280 px and 390 px, no horizontal scrolling) and on the Verify, Evaluation and How-it-works tabs (`eval/axe_check.py`, `eval/axe_result.txt`). The tab bar now follows the ARIA tabs pattern (arrow keys, roving tabindex, labelled panels) and focus rings are 3 px dark indigo. Not covered: the results view after a run, and no screen-reader pass.
- **CI:** the workflow is `docs/ci/github-actions-ci.yml`; copy it to `.github/workflows/` to enable (the push token cannot create workflow files).
