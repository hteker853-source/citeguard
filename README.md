# CiteGuard — check every reference before you submit

> **Flags fabricated, mismatched and retracted references while your full text stays in your browser.**
**Demo video (2:39, live claim check and honest results on real bibliographies): https://youtu.be/83D28GdAzr4**
*(Note: the demo video was recorded on v9.10 showing 185/239 = 77.4% verified; live v9.13 closed four additional false-"Verified" bugs and measures 184/239 = 77.0% verified on the same held-out list and 47/47 on one-field corruptions, with 0 wrongly verified across all completed recall sets.)*


[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-3730A3?style=flat-square)](https://hteker853-source.github.io/citeguard/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY%20HACKS%202026-Responsible%20AI-DC2626?style=flat-square)](https://slayy-hacks.devpost.com/)

---

## 1. The Problem: Hallucinated Citations & Retracted Science

As students, researchers, and journalists increasingly rely on AI writing assistants, **fabricated academic citations ("citation hallucinations")** and **unflagged retracted papers** have become a documented integrity crisis across law, medicine, and academia:

- ***Mata v. Avianca* (S.D.N.Y., 2023):** Lawyers submitted a federal court brief drafted with ChatGPT containing six completely fabricated judicial opinions; the court issued formal sanctions ($5,000 fine), establishing that authors remain responsible for verifying every AI-generated citation.
- **Chelli et al. (*Journal of Medical Internet Research*, May 2024):** Evaluating LLMs for systematic medical reviews found reference hallucination rates of **91.4% (Google Bard)**, **39.6% (GPT-3.5)**, and **28.6% (GPT-4)**, with fabricated titles, authors, and DOIs.
- **Aljamaan et al. (*JMIR Medical Informatics*, 2024):** Introduced the Reference Hallucination Score (RHS), documenting persistent citation fabrication in medical reasoning prompts.
- **Linardon et al. (*JMIR Mental Health*, Nov 2025):** Found **19.9% (35/176)** of GPT-4o citations in mental-health reviews were entirely fabricated and **45.4% (64/141)** of real citations carried bibliographic errors (including broken or invalid DOIs).
- **Sharifi (*Nature*, 2025):** Highlighted how unvetted AI-generated fake references are slipping past peer review into the permanent scientific record.

## How CiteGuard compares to existing tools

*(Verified from official vendor pages on 2026-12-19: `zotero.org/storage`, `reciteworks.com`, `scite.ai/pricing`.)*

| Tool | Primary Role | Verifies existence & DOIs against open registries | Flags retracted papers | Local browser privacy (full text never uploaded) | Pricing *(verified 2026-12-19)* |
|---|---|---|---|---|---|
| **Zotero** (`zotero.org/storage`) | Reference manager (PDF library & formatting) | No automated bibliography audit | Via Retraction Watch integration | Yes (local library + optional cloud sync) | Free & open-source (300 MB free cloud; $20/yr 2 GB, $60/yr 6 GB) |
| **ReciteWorks** (`reciteworks.com`) | In-text ↔ reference-list consistency checker (APA, Harvard, Chicago author-date) | Focuses on in-text vs. reference matching | **Yes** | Uploads document for server-side check | Free tier (2 uploads/day, 2,500 words, 50 refs); $6 3-day pass, $8–$10/mo, $80/yr |
| **Scite** (`scite.ai/pricing`) | Smart Citations (supporting/contrasting) & AI search | Yes (proprietary citation index) | **Yes** | Server-side cloud platform | 7-day free trial; $12/mo Basic, $40/mo Pro/Team (billed annually), custom Enterprise |
| **CiteGuard** | Pre-submission citation verification & hallucination triage | **Yes** (Crossref + DataCite + Europe PMC + OpenAlex) | **Yes** (Crossref notices + OpenAlex flags) | **Yes** (PDF/DOCX/text parsed locally; only title, first author, DOI sent) | **Free & open-source (MIT)** |

---

## 2. What it does

Paste a manuscript or reference list, or drop PDF, DOCX, BibTeX, TXT or MD files. Each reference is looked up by DOI (including automatic `arXiv:` → DataCite DOI resolution) or title in **Crossref, DataCite, OpenAlex, and Europe PMC** and labelled:

| Label | Meaning |
|---|---|
| **Verified** | A record exists in Crossref, DataCite, OpenAlex, or Europe PMC and normalized title (including harmless UK/US spelling variants), authors, and official registry years (`published-online`, `published-print`, `issued`) agree; for title-less STEM citations with a valid DOI whose author & year agree, labelled **Verified (by DOI only — title not comparable)** |
| **Unverified (not in registries)** | No matching record was found in open registries — **not** an accusation of fabrication (common for books, regional journals, preprints, and non-English monographs) |
| **Conflicting metadata** | A matching record exists, but title, author, year, or volume differs |
| **Likely fabricated** | Reserved strictly for strong affirmative conflict: an explicit DOI resolves to an unrelated work where **both title and author** disagree, or an explicit DOI returns 404 across **both Crossref and DataCite** (independent of OpenAlex quota) |
| **Retracted** | The work is flagged retracted, or Crossref holds a retraction notice for it |
| **Could not verify (service limit)** | Temporary rate limit (e.g. OpenAlex HTTP 429), 5xx, network error, or timeout after queued exponential backoff retries — **never** treated as missing (`NOT_FOUND`) or fabricated (`HALLUCINATED`); retry is offered |

Reports export as CSV, Markdown, JSON, print/PDF, or a BibTeX file of the verified entries.

![Start](docs/screenshots/01_start.png)

References are read in six styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago) and BibTeX, from pasted text or PDF, DOCX, BibTeX, TXT and MD files. Before sending anything, the app lists the references it detected and exactly what will be sent.

**What leaves your device:** your files and full text stay in the browser. For each reference only its title, first author and DOI are sent to Crossref, DataCite, OpenAlex, and Europe PMC, plus `doi.org` for a DOI those do not know (`api.crossref.org`, `api.datacite.org`, `api.openalex.org`, `www.ebi.ac.uk`).

## 3. Evaluation — held-out list and recall (v9.13, 20 Dec 2026)

Percentages are over completed checks. Checks that hit a registry service limit are `UNABLE_TO_VERIFY` and are counted separately, never as fabricated.

| Set (`eval/results_recall_v913.json`) | n (completed) | Caught | Wrongly verified |
|---|---:|---:|---:|
| (a) fake-DOI probes written by us | 12 (7) | 7/7 | 0 |
| (b1) one-field corruptions of real citations | 48 (47) | 47/47 | 0 |
| (b2) five targeted corruption types | 15 (15) | 15/15 | 0 |
| (c) LLM-invented citations | 40 (16) | 16/16 | 0 |

**Held-out list (collected on 20 Dec after a code freeze; run again, unchanged, after false-"Verified" bugs found in reviews were fixed):** 240 DOI-bearing references from 24 articles in 12 disciplines, none seen before; where the printed text had no DOI (139 of 240) the script appended it. Verified: **77.0% (184/239, 95% CI 71.2–81.9%)**; Conflicting: 54/239; called fabricated: 1/239; not completed: 1.

**The other real-reference lists are not held-out tests.** The parsing and year rules were developed on them, so we do not report a verified rate from them or from the synthetic set. A later re-posting of a paper under its own DOI ("posted content", same first author and title, two or more years newer) is not offered as the original; if no registry year for the original is available and the reference prints no year, this cannot be detected. The held-out file is `eval/results_heldout_v913.json`, built by `eval/collect_heldout_v98.py`.

v9.7 changes: access dates and HTML tags are ignored, "Surname AB: Title" lists and conference names are kept out of the title, references that print no title are checked by DOI only (or reported as unverifiable), and a one-year difference is accepted only when the cited DOI, the title and the first author all match. Ordinary spelling differences between a printed reference and the registry still show as **Conflicting** with a "Registry says" comparison for a human to judge.

![Report](docs/screenshots/02_report.png)

**Data.** `eval/styles.json`: 120 real references drawn at random from Crossref journal articles (2000 onward) and formatted by the publishers' own metadata in six styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago); 96 of them with one field corrupted (year, first author, one co-author, or one title word); 50 retracted works from Crossref's retraction notices. `eval/fabricated_styles.json`: 195 references invented by an open model (Qwen2.5-7B-Instruct, run on Colab) in the same six styles, after removing 22 whose title exists in Crossref. Dev and test halves contain different works. Checks were developed on the dev half; the test half was run **twice** (code fixes in between, driven only by dev-half failures; see the history below), through the same code as the app.

| Held-out test | Result | 95% CI |
|---|---|---|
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

## Earlier development runs

Runs on PMC, arXiv and Crossref reference lists were used to find and fix parsing errors, so they are not tests and no rate is quoted from them here. Their raw results are kept in `eval/results_real_*.json` and `eval/results_fresh_crossref_*.json`.

**Caveats.** Test references come from Crossref metadata, so scanned or hand-typed lists with typos are not measured. In the held-out run, 139 of the 240 reference texts did not print a DOI and the test script appended the registry's DOI to them (`eval/run_real.ts`).

```bash
python3 eval/collect_styles.py && python3 eval/filter_fabricated_styles.py
npx esbuild eval/run_styles.ts --bundle --platform=node --format=esm --outfile=eval/out/styles.mjs
node eval/out/styles.mjs test
npm test                           # parser + verifier unit tests (69, incl. 429/500/timeout, DOI-404, short-title author & co-author guards)
```

## 4. Architecture

```mermaid
flowchart LR
    U["Your browser"] --> P["File and reference parser<br/>PDF.js · Mammoth · BibTeX"]
    P -->|title, first author, DOI| CR["Crossref (bibliographic + title)"]
    P -->|DOI / arXiv ID| DC["DataCite"]
    P -->|DOI, title| OA["OpenAlex"]
    P -->|unmetered fallback| EP["Europe PMC"]
    CR & DC & OA & EP --> M["3-state matching rules & retraction checks"]
    M --> R["Report and exports"]
    P -.->|claim sentence, stays local| T["Topic match & NLI<br/>MiniLM / DeBERTa"]
    T --> R
```

## 5. Limits & known false-"Verified" cases

- **Journal / venue names, page ranges, and issue numbers are not compared.** A citation with a wrong journal name, wrong page range, or wrong issue number can still be marked **Verified** if its DOI/title, authors, year, and volume match.
- **Volume numbers** are compared only when written as `12(3)` or `vol. 12`; other formats (such as `Nature 521, 436`) are not compared.
- **Non-Latin registry records:** when the registry spells authors in Cyrillic, Arabic, or CJK, Latin co-author surnames cannot be compared automatically.
- **Title-less DOI-only references:** references that print no title are checked by DOI, first author, and year only, and are explicitly labelled *Verified (DOI only — title not comparable)*.
- **Closed in v9.13 (regression-tested):** fabricated first author on a short-titled paper, short co-author surname matching inside a longer name, unchecked last author in a list, and silent DOI replacement when a registry service does not respond.

Books, reports, theses and very new papers are often missing from these registries. Crossref allows about one title search per second, so long lists take a while. Every flag is a prompt to check by hand, not a verdict.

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

## Security & Privacy (checked 2026-12-19)

- **Dependencies:** `npm audit` reports 0 vulnerabilities (production and dev).
- **Headers:** GitHub Pages cannot set HTTP headers, so the page ships a Content-Security-Policy `<meta>` (scripts only from this site, jsDelivr and cdnjs; network only to Crossref, DataCite, OpenAlex, Europe PMC `www.ebi.ac.uk`, jsDelivr, cdnjs and Hugging Face; no frames, no forms, no plugins) and `referrer: no-referrer`. It was tested with a lookup run and produced no CSP violations.
- **What leaves your device:** your files and full text do not. Per reference: title, first author and DOI go to Crossref, DataCite, OpenAlex, and Europe PMC. The optional models are downloaded from jsDelivr and Hugging Face once; those hosts see your IP address.
- **Secrets:** the repository history was scanned with a key/token pattern search: no findings. No required API keys; the registries are public (an optional user-supplied OpenAlex key or contact email can be saved locally in browser `localStorage`).
- **Accessibility (re-verified 2026-12-18 on redesigned UI):** axe-core (WCAG 2.0 to 2.2 A and AA) found **0 violations** and **0 console errors** on the redesigned Verify, Evaluation, and About tabs (`eval/axe_check.py`). The tab bar follows the ARIA tabs pattern (arrow keys, roving tabindex, labelled panels) and focus rings are 3 px dark indigo. Not covered: manual screen-reader walkthrough.
- **CI:** the workflow is `docs/ci/github-actions-ci.yml`; copy it to `.github/workflows/` to enable (the push token cannot create workflow files).
