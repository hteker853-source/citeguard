import json, urllib.request, urllib.parse, random, time, os

EMAIL = "citeguard-eval@example.org"
OUT = "/home/gh/yarisma-projeleri/slayhacks/citeguard/benchmark"
os.makedirs(OUT, exist_ok=True)
random.seed(20261216)

def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": f"CiteGuard-DatasetBuilder/2.0 (mailto:{EMAIL})"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())

def ollama_hallucinations(domain, count=7):
    prompt = f"""Generate {count} completely fictional, realistic-sounding academic paper citations in {domain} that DO NOT EXIST.
Return ONLY a JSON array of objects with keys: "title" (string, 9-16 words, plausible academic title), "author" (string, realistic last name only), "year" (integer between 2021 and 2025). No markdown, no extra text."""
    body = json.dumps({"model": "qwen2.5:3b", "prompt": prompt, "stream": False, "format": "json"}).encode()
    req = urllib.request.Request("http://127.0.0.1:11434/api/generate", data=body, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            resp = json.loads(r.read().decode()).get("response", "[]")
            parsed = json.loads(resp)
            if isinstance(parsed, dict):
                for v in parsed.values():
                    if isinstance(v, list):
                        parsed = v
                        break
            out = []
            for item in (parsed if isinstance(parsed, list) else []):
                if isinstance(item, dict) and item.get("title") and item.get("author"):
                    out.append({
                        "title": str(item["title"]).strip(),
                        "author": str(item["author"]).strip().split()[-1],
                        "year": int(item.get("year") or 2024),
                        "domain": domain,
                    })
            return out[:count]
    except Exception as e:
        print(f"Ollama fallback for {domain}: {e}")
        return []

# 1. Fetch 130 real multi-domain works from OpenAlex (8 disciplines)
DOMAINS = [
    ("Medicine", "clinical+trial+cardiology"),
    ("Computer Science", "transformer+neural+network"),
    ("Physics", "quantum+entanglement+superconductor"),
    ("Biology", "crispr+gene+editing"),
    ("Climate Science", "climate+change+ocean+warming"),
    ("Economics", "monetary+policy+inflation"),
    ("Psychology", "cognitive+behavioral+memory"),
    ("Engineering", "battery+lithium+solid+state"),
]

real_pool = []
seen_dois = set()
for dom, q in DOMAINS:
    url = f"https://api.openalex.org/works?search={q}&filter=has_doi:true,is_retracted:false,publication_year:2015-2024&per-page=22&mailto={EMAIL}"
    try:
        d = fetch_json(url)
        for w in d.get("results", []):
            doi = (w.get("doi") or "").replace("https://doi.org/", "").strip()
            title = (w.get("display_name") or "").strip()
            yr = w.get("publication_year")
            auths = [a.get("author", {}).get("display_name", "") for a in w.get("authorships", []) if a.get("author")]
            if doi and title and len(title) > 25 and yr and auths and doi.lower() not in seen_dois:
                seen_dois.add(doi.lower())
                last = auths[0].split()[-1]
                if len(last) >= 3 and last.isalpha():
                    real_pool.append({
                        "title": title,
                        "authors": ", ".join(auths[:3]),
                        "firstAuthorLast": last,
                        "year": int(yr),
                        "doi": doi,
                        "domain": dom,
                    })
    except Exception as e:
        print("OpenAlex domain err:", dom, e)
    time.sleep(0.2)

random.shuffle(real_pool)
print(f"Fetched {len(real_pool)} real multi-domain papers")

# 2. Fetch 36 real retracted works from OpenAlex (verified is_retracted=true with DOI)
retracted_pool = []
url_ret = f"https://api.openalex.org/works?filter=is_retracted:true,has_doi:true,publication_year:2010-2024&per-page=45&mailto={EMAIL}"
d_ret = fetch_json(url_ret)
for w in d_ret.get("results", []):
    doi = (w.get("doi") or "").replace("https://doi.org/", "").strip()
    title = (w.get("display_name") or "").strip()
    yr = w.get("publication_year")
    auths = [a.get("author", {}).get("display_name", "") for a in w.get("authorships", []) if a.get("author")]
    if doi and title and len(title) > 20 and yr and auths:
        last = auths[0].split()[-1]
        retracted_pool.append({
            "expected": "RETRACTED",
            "category": "retracted_doi",
            "title": title,
            "authors": ", ".join(auths[:3]),
            "firstAuthorLast": last,
            "year": int(yr),
            "doi": doi,
            "domain": "Multi-Domain",
        })
random.shuffle(retracted_pool)
retracted_pool = retracted_pool[:30]
print(f"Fetched {len(retracted_pool)} real retracted papers")

# 3. Generate 50 realistic LLM hallucinations across all 8 domains via Ollama qwen2.5:3b
hall_raw = []
for dom, _ in DOMAINS:
    hall_raw.extend(ollama_hallucinations(dom, count=7))
random.shuffle(hall_raw)
hall_raw = hall_raw[:50]
print(f"Generated {len(hall_raw)} open-LLM synthetic hallucinations via qwen2.5:3b")

# Build 200 balanced examples:
# - 50 VERIFIED with DOI (25 dev, 25 test)
# - 30 VERIFIED without DOI (15 dev, 15 test)
# - 40 MISMATCH (20 year-perturbed, 20 author-perturbed -> 20 dev, 20 test)
# - 50 HALLUCINATED (30 no-DOI, 10 invented fake-DOI, 10 real-DOI+fake-title trap -> 25 dev, 25 test)
# - 30 RETRACTED (15 dev, 15 test)
assert len(real_pool) >= 120, f"Need >=120 real papers, got {len(real_pool)}"

verified_doi = [{**p, "expected": "VERIFIED", "category": "verified_with_doi"} for p in real_pool[:50]]
verified_nodoi = [{**p, "doi": None, "expected": "VERIFIED", "category": "verified_without_doi"} for p in real_pool[50:80]]

mismatch = []
for i, p in enumerate(real_pool[80:120]):
    if i < 20:
        shift = random.choice([-3, -2, 2, 3])
        mismatch.append({**p, "year": p["year"] + shift, "expected": "MISMATCH", "category": "mismatch_year"})
    else:
        fake_auth = random.choice(["Kowalski", "Bhatnagar", "Thornton", "Sorensen", "Delgado"])
        mismatch.append({**p, "authors": f"{fake_auth}, A.", "firstAuthorLast": fake_auth, "expected": "MISMATCH", "category": "mismatch_author"})

hallucinated = []
for i, h in enumerate(hall_raw):
    if i < 30:
        hallucinated.append({
            "expected": "HALLUCINATED", "category": "hallucinated_no_doi",
            "title": h["title"], "authors": f"{h['author']}, M.", "firstAuthorLast": h["author"],
            "year": h["year"], "doi": None, "domain": h["domain"]
        })
    elif i < 40:
        fake_doi = f"10.1038/s41586-024-{random.randint(90001,99999)}-z"
        hallucinated.append({
            "expected": "HALLUCINATED", "category": "hallucinated_fake_doi",
            "title": h["title"], "authors": f"{h['author']}, R.", "firstAuthorLast": h["author"],
            "year": h["year"], "doi": fake_doi, "domain": h["domain"]
        })
    else:
        # HARDEST TRAP: Real DOI from real_pool attached to completely unrelated LLM-fabricated title!
        trap_doi = real_pool[i % 40]["doi"]
        hallucinated.append({
            "expected": "HALLUCINATED", "category": "hallucinated_real_doi_fake_title",
            "title": h["title"], "authors": f"{h['author']}, S.", "firstAuthorLast": h["author"],
            "year": h["year"], "doi": trap_doi, "domain": h["domain"]
        })

def split_half(arr):
    mid = len(arr) // 2
    return arr[:mid], arr[mid:]

dev_set, test_set = [], []
for grp in [verified_doi, verified_nodoi, mismatch, hallucinated, retracted_pool]:
    d_part, t_part = split_half(grp)
    dev_set.extend(d_part)
    test_set.extend(t_part)

random.shuffle(dev_set)
random.shuffle(test_set)

for idx, item in enumerate(dev_set): item["id"] = f"dev-{idx+1:03d}"
for idx, item in enumerate(test_set): item["id"] = f"test-{idx+1:03d}"

open(f"{OUT}/dataset_dev.json", "w").write(json.dumps(dev_set, indent=2))
open(f"{OUT}/dataset_test.json", "w").write(json.dumps(test_set, indent=2))
print(f"SAVED dataset_dev.json ({len(dev_set)}) and dataset_test.json ({len(test_set)})!")
