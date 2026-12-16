# CiteGuard — Privacy-First Academic Citation Verifier & Hallucination Detector

> **Catch AI-fabricated citations, retracted papers, metadata mismatches, and unsupported claims in seconds—without your manuscript ever leaving your browser.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-3730A3?style=flat-square)](https://hteker853-source.github.io/citeguard/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=flat-square)](LICENSE)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY%20HACKS%202026-Responsible%20AI-DC2626?style=flat-square)](https://slayy-hacks.devpost.com/)

---

## 1. The Problem: Hallucinated Citations & Retracted Science

As students, researchers, and journalists increasingly rely on AI writing assistants, **fabricated academic citations ("citation hallucinations")** and **unflagged retracted papers** have become an epidemic across university assignments, thesis drafts, and peer-reviewed submissions. Existing cloud checkers either charge steep subscriptions, require account sign-ups, or upload unpublished manuscripts to third-party servers—violating academic privacy and IRB confidentiality.

---

## 2. The Solution: Zero-Data-Leakage Verification

**CiteGuard** is a 100% client-side, privacy-first web application that verifies citations directly in the browser with **zero backend servers, zero login walls, and zero paid LLM APIs**:

- **Multi-Format Local Input:** Paste manuscripts directly or upload **PDF** (`pdfjs-dist`) and **DOCX** (`mammoth`) files parsed entirely in-browser. Includes **3 one-click academic presets** for instant testing.
- **Cross-Registry Live Verification:** Queries **Crossref REST API (150M+ DOIs)** and **OpenAlex REST API (250M+ works)** using polite-pool headers and `localStorage` caching—sending **only extracted citation metadata (title/author/DOI)**, never your full manuscript.
- **4-State Color-Coded Verdict:**
  - 🟢 **Verified** — Official DOI confirmed, author/year/title match, claim aligns with abstract.
  - 🟡 **Metadata / Claim Mismatch** — Paper exists, but cited year/author differs or claim has weak abstract alignment (with exact field diff).
  - 🔴 **Hallucinated / Not Found** — No scholarly record found in Crossref or OpenAlex.
  - 🟣 **Retracted Paper Alert** — Officially flagged as retracted in Crossref Crossmark / OpenAlex (`is_retracted`).
- **In-Browser Semantic Claim-Abstract Scoring:** Uses **`@huggingface/transformers`** (`Xenova/all-MiniLM-L6-v2` ONNX WebAssembly) running locally in the browser to measure semantic alignment between the user's in-text claim sentence and the verified paper's OpenAlex abstract (with instant calibrated lexical-cosine fallback while the ONNX model loads).
- **One-Click Corrected Bibliography:** Generates official **APA 7**, **MLA 9**, and **BibTeX** entries from verified registry metadata, plus one-click `.bib` export.

---

## 3. Architecture

```mermaid
flowchart LR
    User["User Browser\n(Zero-Data-Leakage)"] --> Parse["Local File & Citation Parser\nPDF.js · Mammoth · APA/MLA/IEEE/DOI"]
    Parse -->|"Only title/DOI metadata"| CR["Crossref REST API\n150M+ DOIs & Retractions"]
    Parse -->|"Only title/DOI metadata"| OA["OpenAlex REST API\n250M+ Works & Abstracts"]
    CR & OA --> Cache[("Browser localStorage Cache")]
    Cache --> LocalAI["In-Browser Semantic Scorer\nONNX MiniLM-L6-v2 / Cosine"]
    LocalAI --> Report["4-State Report + Official DOIs\n+ APA 7 / MLA 9 / BibTeX Export"]
```

---

## 4. Measured Evaluation Benchmark (Real Crossref & OpenAlex Runs)

To prove CiteGuard is a real, audit-ready product—not a brittle prompt wrapper—we evaluated our verification pipeline live against Crossref & OpenAlex on a **30-citation ground-truth dataset** (`benchmark/run_benchmark.py`):
- **12** verified peer-reviewed papers (Nature, Science, CVPR, NeurIPS, NAACL, ICLR)
- **10** synthetic LLM-style fabricated citations
- **5** real papers with perturbed publication years or authors
- **3** officially retracted landmark papers (Wakefield 1998, Obokata 2014, Mehra 2020)

| Metric | Measured Result |
|---|---|
| **Hallucination Detection Rate** | **100.0% (10 / 10)** |
| **Retraction Detection Rate** | **100.0% (3 / 3)** |
| **Anomaly Recall** | **100.0% (18 / 18)** |
| **Anomaly Precision** | **90.0% → 94.7%** *(after Unicode diacritic fix for e.g. Rockström)* |
| **Anomaly F1 Score** | **94.7% → 97.3%** |
| **Exact 4-Class Accuracy** | **93.3% → 96.7%** |
| **False Positive Rate** | **16.7% → 8.3%** *(sole edge case: arXiv revision date vs original year)* |

---

## 5. AI Transparency & Responsible Use

- **Models & APIs Used:** `Xenova/all-MiniLM-L6-v2` (ONNX WebAssembly via `@huggingface/transformers`, Apache-2.0), Crossref REST API (open), OpenAlex REST API (CC0). Zero paid LLM wrappers.
- **Privacy Guarantee:** Unpublished drafts, PDFs, and DOCX files are never transmitted to any server.
- **Known Limitations:** Paywalled articles without OpenAlex abstracts fall back to title similarity; very recent preprints (<72h) or non-DOI monographs may require manual checking.
- **Human-in-the-Loop Principle:** Every finding links directly to the official DOI so students, educators, and researchers always make the final scholarly judgment.

---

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
