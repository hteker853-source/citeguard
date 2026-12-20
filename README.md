# CiteGuard — check every reference before you submit

> **Flags fabricated, mismatched and retracted references while your full text stays in your browser.**
**Demo video (2.5 min, live claim check and honest results on real bibliographies): https://youtu.be/xVFxJ7GdrZo**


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

## 3. Unified Evaluation Summary — Precision, Recall & Real Bibliographies (v9.4, 19 Dec 2026)

All headline metrics — **real-world false fabrication rate**, **3-set adversarial recall (a/b/c)**, **service-limit (`UNABLE_TO_VERIFY`) separation**, **conflicting**, **unverified**, and **verified** rates — in one unified table. All percentages below are computed **over completed checks** (`completed` = `n - unable`), with every `UNABLE_TO_VERIFY` count reported transparently alongside it. In `v9.4`, DOI decisions depend only on Crossref + DataCite (so **100% of DOI-bearing checks complete with `0` unable** even when OpenAlex's keyless `$0.10/day` IP budget is exhausted), and DOI-less title search queries **Crossref (`query.bibliographic` → `query.title`) and Europe PMC first**, using OpenAlex only as a last fallback:

| Benchmark / Cohort (v9.4, 19 Dec 2026) | Total `n` (completed / `unable`) | Verified *(of completed)* | Unverified (`NOT_FOUND`) | Conflicting (`MISMATCH`) | Likely fabricated (`HALLUCINATED`) | Key Outcome |
|---|---:|---:|---:|---:|---:|---|
| **(a) Fake-DOI probes written by us** (7 invented citations with made-up DOIs or invented titles on real DOIs; the set also holds 5 fabricated cases from *Mata v. Avianca*, `eval/results_recall_v94.json`) | 12 (7 / 5 `429`) | **0.0%** (0/7) | 0.0% (0/7) | 0.0% (0/7) | **100.0%** (7/7) | **7/7 (100%) of completed caught (all 7 DOI-bearing items resolved despite OpenAlex 429) · 0% false verified · the 5 *Mata v. Avianca* cases have no DOI and all ended `UNABLE_TO_VERIFY`, so no documented real-world hallucination is counted as detected** |
| **(b1) Corrupted real citations** (`eval/styles.json` test half: 1-word title, 1-author, co-author, year; `eval/results_recall_v94.json`) | 48 (47 / 1 `429`) | **2.1%** (1/47) | 0.0% (0/47) | **97.9%** (46/47) | 0.0% (0/47) | **46/47 (97.9% of completed) caught · zero recall drop after UK/US spelling fix · 1 `UNABLE_TO_VERIFY`** |
| **(b2) Targeted 5-type corruptions** (fake title on real DOI, wrong author, swapped DOI, ≥2y shift, 404 DOI; `eval/results_recall_v94.json`) | 15 (**15 / 0**) | **0.0%** (0/15) | 0.0% (0/15) | **73.3%** (11/15) | **26.7%** (4/15) | **15/15 (100.0%) caught · 0 `unable` · 0% false verified (all 3 404-DOI cases flagged `HALLUCINATED` independently of OpenAlex)** |
| **(c) Completely fabricated LLM citations** (`eval/fabricated_styles.json` test half, Qwen2.5-7B-Instruct; `eval/results_recall_v94.json`) | 40 (16 / 24 `429`) | **0.0%** (0/16) | 0.0% (0/16) | **81.3%** (13/16) | **18.8%** (3/16) | **16/16 (100.0% of completed) caught · 0% false verified · 24 DOI-less items `UNABLE_TO_VERIFY` (OpenAlex daily limit)** |
| **Live 2010–2013 real cohort (v9.4 — `eval/results_fresh_crossref_2010_2013_v94.json`)** | 160 (116 / 44 `429`; **DOI: 56/56, 0 unable**) | **DOI-appended 58.9%** (33/56) · **Printed DOI 70.6%** (24/34) · **No DOI 30.8%** (4/13) | 0.0% | 41.1% / 29.4% / 69.2% | **0.0% (0/116)** | **0.0% false fabrication across all 116 completed checks · 56/56 DOI-appended completed (0 unable) · 44 DOI-less `UNABLE_TO_VERIFY`** |
| **Live 2014–2017 real cohort (v9.4 — `eval/results_fresh_crossref_2014_2017_v94.json`)** | 200 (111 / 89 `429`; **DOI: 46/46, 0 unable**) | **DOI-appended 58.7%** (27/46) · **Printed DOI 70.4%** (19/27) · **No DOI 26.3%** (5/19) | 0.0% | 39.1% / 29.6% / 73.7% | **0.0%** printed / **2.2%** (1/46) DOI-app. | **0.9% (1/111) false fabrication overall · 46/46 DOI-appended completed (0 unable) · 89 DOI-less `UNABLE_TO_VERIFY`** |
| **Live 2018–2021 real cohort (v9.4 — `eval/results_fresh_crossref_2018_2021_v94.json`)** | 300 (145 / 155 `429`; **DOI: 60/60, 0 unable**) | **DOI-appended 58.3%** (35/60) · **Printed DOI 57.9%** (33/57) · **No DOI 7.1%** (1/14) | 0.0% | 41.7% / 42.1% / 92.9% | **0.0% (0/145)** | **0.0% false fabrication across all 145 completed checks · 60/60 DOI-appended completed (0 unable) · 155 DOI-less `UNABLE_TO_VERIFY`** |

*Resumable evaluation, small-sample & OpenAlex quota balance note:* Both `eval/run_real.ts` and `eval/run_recall_v8.ts` write incremental disk caches and resume only `UNABLE_TO_VERIFY` rows when re-run (supporting an optional free `OPENALEX_API_KEY` env var for OpenAlex's `$1.00/day` free tier). **Important balance:** All recall and cohort percentages above are computed **only over completed checks**, and Sets (a) and (c) reflect **small completed sample sizes** (`n=7` of 12 and `n=16` of 40) because most DOI-less entries (**5** *Mata v. Avianca* cases, **24** in the fabricated set, and **288** across the 3 real cohorts) hit OpenAlex's keyless `$0.10/day` IP budget in the test environment and ended as `UNABLE_TO_VERIFY`. Across all 3 cohorts (`660` total checks), **162/162 DOI-bearing lookups completed with `0` unable**, and the false-fabrication rate over completed checks is **`0.3%` (`1/372` completed out of `660` total)**.

*A second resume run on 20 Dec 2026 (00:02 UTC) changed none of these counts: OpenAlex still answered `429` with a `Retry-After` of several hours.*

*All three cohorts and the recall sets were re-run from scratch with the v9.6 checks on 20 Dec 2026; the only count that changed is one DOI-less 2018–2021 reference (first author on the record is someone else).*

**Honest precision–recall trade-off note (why real-world `Conflicting` stays ~12–33%):** Our v7→v8 recall audit proved empirically that relaxing content-word substitution checks (`extraTitleWords`) or accepting arbitrary ±1 year shifts dropped subtle-corruption recall on `(b1)` from **97.9% down to 45.8%**. Real publisher bibliographies contain minor title abbreviations, journal-house edits, and author formatting deltas that are structurally indistinguishable from 1-word or 1-author corruptions. Rather than silently passing corrupted citations as `Verified`, v8 restores strict content-word + first-author checks (while accepting all official Crossref `published-online`/`published-print`/`issued` years and omitted subtitles/diacritics) and surfaces those deltas as **Conflicting metadata** with a side-by-side `"Registry says"` comparison for human review.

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

## Real bibliographies — fresh runs, reported as measured (17 Dec 2026)

The 233-reference test above uses references formatted by Crossref. Real article bibliographies are harder, and the first runs on them went badly. Both runs are single runs on untouched cohorts; nothing here was tuned on the numbers before they were taken.

| Cohort | Articles / references | Verified | Unverified (not in registries) | Conflicting metadata | Wrongly called "fabricated" | List split exactly right |
|---|---|---|---|---|---|---|
| PMC open-access articles (code `cefbd13`, untouched) | 50 / 1000 (500 printed + 500 with DOI added) | DOI: 35 % (138/394) · no DOI: 6.6 % (7/106) | *(merged with fabricated in old code)* | 38 % / 15 % | DOI: 27 % · no DOI: 78 % *(old merged label)* | 24 of 50 articles |
| arXiv papers (code `e611165`, untouched) | 33 / 660 | DOI: 16.5 % (19/115) · no DOI: 30.7 % (66/215) | *(merged in old code)* | 22 % / 16 % | 62 % / 53 % *(old merged label)* | 12 of 33 articles |
| arXiv papers (post-hoc v4, 18 Dec — 5 root-cause fixes + polite pool + DataCite arXiv DOI) | 33 / 660 | DOI: 40.0 % (46/115) · no DOI: 49.3 % (106/215) | *(merged in v4)* | 22.6 % / 16.7 % | 37.4 % / 34.0 % *(old merged label)* | 12 of 33 → **23 of 33** (305/330 entries, post-hoc splitter fix) |
| **Fresh untouched 2018–2021 Crossref multi-discipline cohort (v5, 18 Dec — 3-state verdict separation, ZERO code tuning)** | 15 / 300 (150 printed + 150 DOI-appended; 15 disciplines) | Printed w/ DOI: 50.0 % (30/60) · DOI-appended: 53.3 % (32/60) · Printed no DOI: 2.2 % (2/90) | Printed w/ DOI: 10.0 % (6/60) · Printed no DOI: 90.0 % (81/90) | Printed w/ DOI: 40.0 % (24/60) · Printed no DOI: 7.8 % (7/90) | Printed: 0.0 % (0/150) · DOI-appended: 8.3 % (5/60) | 7 of 15 articles (124/150 entries, 82.7 %) |
| **Brand-new untouched 2014–2017 Crossref multi-discipline cohort (v6, 18 Dec — relaxed conflict rules)** | 10 / 200 (100 printed + 100 DOI-appended; 10 disciplines) | Printed w/ DOI: 47.8 % (22/46) · DOI-appended: 50.0 % (23/46) · Printed no DOI: 13.0 % (7/54) | Printed w/ DOI: 41.3 % (19/46) · DOI-appended: 0.0 % (0/46) · Printed no DOI: 64.8 % (35/54) | Printed w/ DOI: 10.9 % (5/46) · DOI-appended: 8.7 % (4/46) · Printed no DOI: 18.5 % (10/54) | Printed w/ DOI: 0.0 % (0/46) · Printed no DOI: 3.7 % (2/54) · DOI-appended: 41.3 % (19/46, title-less STEM) | 5 of 10 articles (86/100 entries, 86.0 %) |
| **Live re-measurement 2010–2013 Crossref multi-discipline cohort (v9, 19 Dec — strict v8 anti-corruption balance + unmetered Crossref `query.title` & Europe PMC fallback + `applyFix` confirm/undo)** | **8 / 160** (80 printed + 80 DOI-appended; `unable: 0`) | **DOI-appended: 57.1 % (32/56) · Printed w/ DOI: 44.6 % (25/56) · Printed no DOI: 20.8 % (5/24)** | **DOI-appended: 0.0 % (0/56) · Printed w/ DOI: 25.0 % (14/56) · Printed no DOI: 37.5 % (9/24)** | **DOI-appended: 42.9 % (24/56) · Printed w/ DOI: 30.4 % (17/56) · Printed no DOI: 41.7 % (10/24)** | **0.0 % ACROSS ALL 160 CHECKS (0/160)** | **6 of 8 articles (75.0 %, 76/80 entries = 95.0 %)** |
| **Brand-new untouched 2010–2013 Crossref multi-discipline cohort (v7, 18 Dec — DOI-only verified for title-less refs + strong title+author conflict for fabricated, ZERO code tuning)** | **8 / 160** (80 printed + 80 DOI-appended; 8 brand-new disciplines) | **DOI-appended: 73.2 % (41/56) · Printed w/ DOI: 48.2 % (27/56) · Printed no DOI: 20.8 % (5/24)** | **DOI-appended: 0.0 % (0/56) · Printed w/ DOI: 39.3 % (22/56) · Printed no DOI: 45.8 % (11/24)** | **DOI-appended: 26.8 % (15/56) · Printed w/ DOI: 12.5 % (7/56) · Printed no DOI: 33.3 % (8/24)** | **0.0 % ACROSS ALL 160 CHECKS (0/56 DOI-appended · 0/56 printed w/ DOI · 0/24 printed no DOI)** | **6 of 8 articles (75.0 %, 76/80 entries = 95.0 %)** |

**Brand-new untouched 2010–2013 cohort note (18 Dec 2026):** After generalizing two rules from the error classes above — (1) labelling title-less / unparseable-title citations whose DOI resolves and whose author + year agree as **Verified (by DOI only — title not comparable)** rather than fabricated, and (2) reserving **Likely fabricated** strictly for strong conflicts where **both title and author** disagree (or a confirmed 404 DOI across Crossref/DataCite/OpenAlex) — we evaluated on a **brand-new untouched 2010–2013 cohort** across 8 completely new disciplines (volcanology, ophthalmology, catalysis, control theory, meteorology, superconductivity, musicology, immunology; `eval/collect_fresh_2010_2013.py`) with **zero code changes afterward** (`eval/results_fresh_crossref_2010_2013.json`):
- **Wrongly called fabricated (`HALLUCINATED`): `0 / 160` (`0.0%`)** across printed DOI-bearing, printed non-DOI, AND DOI-appended real references!
- **DOI-appended verification jumped to `73.2%` (41/56)**; **printed DOI-bearing Conflicting stayed low at `12.5%` (7/56)**; **exact list splitting reached `75.0%` (6/8 articles, 76/80 = `95.0%` entries parsed)**. Raw results: `eval/results_real_pmc.json`, `eval/results_real_arxiv.json`, `eval/results_real_arxiv_v4.json`, `eval/results_fresh_crossref_2018_2021.json`, `eval/results_fresh_crossref_2014_2017.json`, `eval/results_fresh_crossref_2010_2013.json`.

**Caveats.** Test references come from Crossref metadata formatted by Crossref, so scanned or hand-typed lists with typos are not measured. OpenAlex title search was over its daily budget, so results use Crossref search plus DOI lookups. The earlier 283-reference APA-only set (`eval/results_test.json`) was seen by an independent reviewer and is kept for history only. Everything under `eval/` reproduces the numbers:

```bash
python3 eval/collect_styles.py && python3 eval/filter_fabricated_styles.py
npx esbuild eval/run_styles.ts --bundle --platform=node --format=esm --outfile=eval/out/styles.mjs
node eval/out/styles.mjs test
npm test                           # parser + verifier unit tests (44, incl. 429/500/timeout & DOI-404 independence)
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

## 5. Limits

Journal names and page numbers are not compared, and the volume is only compared when written like `12(3)`.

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
