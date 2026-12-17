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
| Verified | A record exists and title, first author and year agree |
| Mismatch | A record exists but a detail differs |
| Likely fabricated | Neither registry has it, or the DOI belongs to a different work |
| Not found in Crossref | OpenAlex could not be searched, so preprints and books were not covered |
| Retracted | The work is flagged retracted, or Crossref holds a retraction notice for it |
| Could not check | The registries did not answer; retry is offered |

Reports export as CSV, Markdown, JSON, print/PDF, or a BibTeX file of the verified entries.

**What leaves your device:** your files and full text stay in the browser. For each reference only its title, first author and DOI are sent to Crossref and OpenAlex.

## 3. Evaluation

283 references across eight disciplines in `eval/`: 104 real, 99 invented by an open model (Qwen2.5-7B-Instruct), 40 real ones with one field corrupted, 40 retracted works. Split in half per class; checks were developed on one half and then run **once** on the other, through the same code as the app. 95% Wilson intervals.

| Held-out test | Result | 95% CI |
|---|---|---|
| Real references marked Verified | 50/51 (98.0%) | 89.7–99.7 |
| Real references called missing | 0/51 | 0–7.0 |
| Fabricated references flagged | 48/48 | 92.6–100 |
| …of which reported not found or fabricated | 40/48 (83.3%) | 70.4–91.3 |
| Corrupted references flagged | 17/20 (85%) | 64.0–94.8 |
| Retracted works detected | 17/20 (85%) | 64.0–94.8 |

Two test references could not be checked (registry errors) and are excluded.

**Topic match on claim sentences** (80 test pairs): a wrong source was caught 40/40 times by both scorers. A sentence rewritten to state the *opposite* finding was caught 1/40 times by the local model and 0/40 by word overlap. The score says whether a source is on topic, never whether it supports the claim.

**Caveats.** References are APA-formatted from registry metadata, so parsing of messy real-world styles is not measured. OpenAlex title search was over its daily budget during the run, so the results are for Crossref search plus DOI lookups. Ground truth for retractions comes from Crossref notices, which the tool also reads. Fabricated items were screened for accidental real titles against Crossref and DataCite (13 removed). After the test run, request queueing and retry for Crossref was added; matching rules were not changed.

```bash
python3 eval/collect.py                 # ground truth
npx esbuild eval/run.ts --bundle --platform=node --format=esm --outfile=eval/out/run.mjs
node eval/out/run.mjs test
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
