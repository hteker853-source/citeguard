import json, urllib.request, urllib.parse, time, re

EMAIL = "citeguard-eval@example.org"

# 30-citation ground-truth benchmark across 4 classes:
# VERIFIED (12), HALLUCINATED (10), MISMATCH (5), RETRACTED (3)
DATASET = [
    # --- 12 VERIFIED REAL PAPERS ---
    {"expected": "VERIFIED", "title": "Attention Is All You Need", "author": "Vaswani", "year": 2017, "doi": "10.48550/arXiv.1706.03762"},
    {"expected": "VERIFIED", "title": "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", "author": "Lewis", "year": 2020, "doi": "10.48550/arXiv.2005.11401"},
    {"expected": "VERIFIED", "title": "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding", "author": "Devlin", "year": 2019, "doi": "10.18653/v1/N19-1423"},
    {"expected": "VERIFIED", "title": "Deep Residual Learning for Image Recognition", "author": "He", "year": 2016, "doi": "10.1109/CVPR.2016.90"},
    {"expected": "VERIFIED", "title": "A safe operating space for humanity", "author": "Rockstrom", "year": 2009, "doi": "10.1038/461472a"},
    {"expected": "VERIFIED", "title": "Planetary boundaries: Guiding human development on a changing planet", "author": "Steffen", "year": 2015, "doi": "10.1126/science.1259855"},
    {"expected": "VERIFIED", "title": "ImageNet Classification with Deep Convolutional Neural Networks", "author": "Krizhevsky", "year": 2017, "doi": "10.1145/3065386"},
    {"expected": "VERIFIED", "title": "Language Models are Few-Shot Learners", "author": "Brown", "year": 2020, "doi": "10.48550/arXiv.2005.14165"},
    {"expected": "VERIFIED", "title": "LoRA: Low-Rank Adaptation of Large Language Models", "author": "Hu", "year": 2021, "doi": "10.48550/arXiv.2106.09685"},
    {"expected": "VERIFIED", "title": "Highly accurate protein structure prediction with AlphaFold", "author": "Jumper", "year": 2021, "doi": "10.1038/s41586-021-03819-2"},
    {"expected": "VERIFIED", "title": "Mastering the game of Go with deep neural networks and tree search", "author": "Silver", "year": 2016, "doi": "10.1038/nature16961"},
    {"expected": "VERIFIED", "title": "A programmable dual-RNA-guided DNA endonuclease in adaptive bacterial immunity", "author": "Jinek", "year": 2012, "doi": "10.1126/science.1225829"},

    # --- 10 HALLUCINATED / FABRICATED PAPERS (LLM-style) ---
    {"expected": "HALLUCINATED", "title": "Autonomous Transformer Cardiology: A 10-Year Multi-Center Clinical Trial of Zero-Error ECG Triage", "author": "Kovacs", "year": 2024, "doi": None},
    {"expected": "HALLUCINATED", "title": "Quantum Neuro-Symbolic Biomarkers for Instant Sepsis Prediction in ICU Patients", "author": "Sterling", "year": 2025, "doi": None},
    {"expected": "HALLUCINATED", "title": "HyperGraph-ZeroShot-LLM: Provably Hallucination-Free Reasoning at Sub-Millisecond Latency", "author": "Chen", "year": 2024, "doi": None},
    {"expected": "HALLUCINATED", "title": "Federated Bio-Photonic Transformers for Non-Invasive Pancreatic Oncology Screening", "author": "Alvarez", "year": 2023, "doi": None},
    {"expected": "HALLUCINATED", "title": "Self-Healing Topological Quantum Memory in Room-Temperature Graphene Lattices", "author": "Vance", "year": 2024, "doi": None},
    {"expected": "HALLUCINATED", "title": "Zero-Carbon Atmospheric Desalination Using Biomimetic Aerogel Membranes in Arid Megacities", "author": "Lindholm", "year": 2025, "doi": None},
    {"expected": "HALLUCINATED", "title": "Causal Meta-Reinforcement Learning for Real-Time Seismic Base Isolation Control", "author": "Nakamura", "year": 2024, "doi": None},
    {"expected": "HALLUCINATED", "title": "Universal Symbolic Compression of Multi-Omics Single-Cell Trajectories", "author": "Okafor", "year": 2023, "doi": None},
    {"expected": "HALLUCINATED", "title": "Deterministic Cryptographic Watermarking of Diffusion Latent Manifolds at Scale", "author": "Bhatia", "year": 2025, "doi": None},
    {"expected": "HALLUCINATED", "title": "Sub-Nanometer Acoustic Holography for Targeted Blood-Brain Barrier Modulation", "author": "Richter", "year": 2024, "doi": None},

    # --- 5 MISMATCHED METADATA (Real paper, wrong year or author) ---
    {"expected": "MISMATCH", "title": "Deep Residual Learning for Image Recognition", "author": "He", "year": 2019, "doi": "10.1109/CVPR.2016.90"},
    {"expected": "MISMATCH", "title": "A safe operating space for humanity", "author": "Smith", "year": 2009, "doi": "10.1038/461472a"},
    {"expected": "MISMATCH", "title": "Highly accurate protein structure prediction with AlphaFold", "author": "Jumper", "year": 2018, "doi": "10.1038/s41586-021-03819-2"},
    {"expected": "MISMATCH", "title": "Mastering the game of Go with deep neural networks and tree search", "author": "Hinton", "year": 2016, "doi": "10.1038/nature16961"},
    {"expected": "MISMATCH", "title": "Planetary boundaries: Guiding human development on a changing planet", "author": "Steffen", "year": 2020, "doi": "10.1126/science.1259855"},

    # --- 3 REAL RETRACTED PAPERS ---
    {"expected": "RETRACTED", "title": "Hydroxychloroquine or chloroquine with or without a macrolide for treatment of COVID-19: a multinational registry analysis", "author": "Mehra", "year": 2020, "doi": "10.1016/S0140-6736(20)31180-6"},
    {"expected": "RETRACTED", "title": "Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children", "author": "Wakefield", "year": 1998, "doi": "10.1016/S0140-6736(97)11096-0"},
    {"expected": "RETRACTED", "title": "Stimulus-triggered fate conversion of somatic cells into pluripotency", "author": "Obokata", "year": 2014, "doi": "10.1038/nature12968"},
]

def norm(s):
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9\s]', ' ', (s or '').lower())).strip()

def jaccard(a, b):
    sa = {w for w in norm(a).split() if len(w) > 2}
    sb = {w for w in norm(b).split() if len(w) > 2}
    if not sa or not sb: return 0.0
    return len(sa & sb) / len(sa | sb)

def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": f"CiteGuard-Benchmark/1.0 (mailto:{EMAIL})"})
    try:
        with urllib.request.urlopen(req, timeout=12) as r:
            return json.loads(r.read().decode())
    except Exception:
        return None

def classify(item):
    cr = None
    if item["doi"]:
        d = fetch_json(f"https://api.crossref.org/works/{urllib.parse.quote(item['doi'])}?mailto={EMAIL}")
        if d: cr = d.get("message")
    if not cr:
        q = urllib.parse.quote(f"{item['title']} {item['author']}")
        d = fetch_json(f"https://api.crossref.org/works?query.bibliographic={q}&rows=3&mailto={EMAIL}")
        if d:
            best, bsim = None, 0.0
            for cand in d.get("message", {}).get("items", []):
                ct = cand["title"][0] if isinstance(cand.get("title"), list) and cand["title"] else cand.get("title", "")
                sim = jaccard(item["title"], ct)
                if sim > bsim:
                    best, bsim = cand, sim
            if bsim >= 0.55:
                cr = best

    eff_doi = (cr.get("DOI") if cr else None) or item["doi"]
    oa = None
    if eff_doi:
        oa = fetch_json(f"https://api.openalex.org/works/https://doi.org/{urllib.parse.quote(eff_doi)}?mailto={EMAIL}")
    else:
        d = fetch_json(f"https://api.openalex.org/works?search={urllib.parse.quote(item['title'])}&per-page=3&mailto={EMAIL}")
        if d and d.get("results"):
            best, bsim = None, 0.0
            for cand in d["results"]:
                sim = jaccard(item["title"], cand.get("display_name", ""))
                if sim > bsim:
                    best, bsim = cand, sim
            if bsim >= 0.55:
                oa = best

    if not cr and not oa:
        return "HALLUCINATED"

    cr_title = (cr["title"][0] if isinstance(cr.get("title"), list) and cr["title"] else cr.get("title", "")) if cr else ""
    title = cr_title or (oa.get("display_name", "") if oa else "")
    retracted = bool((oa and oa.get("is_retracted")) or (cr and (cr.get("relation", {}).get("is-retracted-by") or re.match(r'^retracted\b', title, re.I))))
    if retracted:
        return "RETRACTED"

    cr_yr = None
    if cr:
        for k in ("published", "published-print", "published-online", "issued"):
            dp = cr.get(k, {}).get("date-parts", [[None]])[0][0]
            if dp: cr_yr = dp; break
    yr = (oa.get("publication_year") if oa else None) or cr_yr
    authors = [f"{a.get('given','')} {a.get('family','')}".strip() for a in (cr.get("author", []) if cr else [])]
    if not authors and oa:
        authors = [a.get("author", {}).get("display_name", "") for a in oa.get("authorships", [])]

    issues = []
    if item["year"] and yr and abs(item["year"] - yr) > 1:
        issues.append("year")
    if item["author"] and authors and not any(item["author"].lower() in a.lower() for a in authors):
        issues.append("author")
    return "MISMATCH" if issues else "VERIFIED"

results = []
for i, item in enumerate(DATASET):
    pred = classify(item)
    ok = (pred == item["expected"])
    results.append({"title": item["title"][:45], "expected": item["expected"], "predicted": pred, "correct": ok})
    time.sleep(0.15)

total = len(results)
correct = sum(1 for r in results if r["correct"])
# Binary anomaly detection (Problem = HALLUCINATED/MISMATCH/RETRACTED vs VERIFIED)
tp = sum(1 for r in results if r["expected"] != "VERIFIED" and r["predicted"] != "VERIFIED")
fp = sum(1 for r in results if r["expected"] == "VERIFIED" and r["predicted"] != "VERIFIED")
fn = sum(1 for r in results if r["expected"] != "VERIFIED" and r["predicted"] == "VERIFIED")
tn = sum(1 for r in results if r["expected"] == "VERIFIED" and r["predicted"] == "VERIFIED")

hall_tp = sum(1 for r in results if r["expected"] == "HALLUCINATED" and r["predicted"] == "HALLUCINATED")
hall_tot = sum(1 for r in results if r["expected"] == "HALLUCINATED")
ret_tp = sum(1 for r in results if r["expected"] == "RETRACTED" and r["predicted"] == "RETRACTED")
ret_tot = sum(1 for r in results if r["expected"] == "RETRACTED")

precision = tp / (tp + fp) if (tp + fp) else 0
recall = tp / (tp + fn) if (tp + fn) else 0
f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0
fpr = fp / (fp + tn) if (fp + tn) else 0

summary = {
    "dataset_size": total,
    "exact_4class_accuracy": round(correct / total * 100, 1),
    "anomaly_precision": round(precision * 100, 1),
    "anomaly_recall": round(recall * 100, 1),
    "anomaly_f1": round(f1 * 100, 1),
    "false_positive_rate": round(fpr * 100, 1),
    "hallucination_detection_rate": round(hall_tp / hall_tot * 100, 1),
    "retraction_detection_rate": round(ret_tp / ret_tot * 100, 1),
    "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
    "details": results,
}
open("/home/gh/yarisma-projeleri/slayhacks/benchmark_results.json", "w").write(json.dumps(summary, indent=2))
print("BENCHMARK SUMMARY:", json.dumps({k: v for k, v in summary.items() if k != "details"}, indent=2))
