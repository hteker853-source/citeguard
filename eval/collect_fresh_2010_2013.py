"""Bambaska dokunulmamis taze kohort (Crossref publisher-printed unstructured refs, 2010-2013, 12 yeni disiplin).
Onceki 2014-2017, 2018-2021, 2022-2025 PMC ve 2026 arXiv kohortlarindan hicbir makale/disiplin icermez."""
import json, re, time, urllib.parse, urllib.request

MAILTO = "265907797+hteker853-source@users.noreply.github.com"

SUBJ = [
    "volcanology magma eruption",
    "ophthalmology retina glaucoma",
    "catalysis zeolite hydrogenation",
    "anthropology kinship ethnography",
    "control theory nonlinear feedback",
    "meteorology monsoon cyclone",
    "dentistry periodontal implant",
    "superconductivity cuprate lattice",
    "musicology harmony acoustics",
    "immunology dendritic cytokine",
    "ceramics sintering zirconia",
    "criminology recidivism sentencing",
]

def get(url):
    for _ in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": f"CiteGuard-Eval/1.0 (mailto:{MAILTO})"})
            return json.loads(urllib.request.urlopen(req, timeout=20).read())
        except Exception:
            time.sleep(1.5)
    return None

def clean_ref(s):
    return re.sub(r"\s+", " ", s or "").strip()

seen = set()
out = []
for s in SUBJ:
    q = urllib.parse.quote(s)
    url = (
        f"https://api.crossref.org/works?query={q}"
        f"&filter=has-references:true,from-pub-date:2010-01-01,until-pub-date:2013-12-31,type:journal-article"
        f"&rows=12&mailto={urllib.parse.quote(MAILTO)}"
    )
    j = get(url)
    got = 0
    for it in (j or {}).get("message", {}).get("items", []):
        doi = (it.get("DOI") or "").lower()
        if not doi or doi in seen or got >= 1:
            continue
        raw_refs = it.get("reference") or []
        refs = []
        for r in raw_refs:
            u = clean_ref(r.get("unstructured"))
            if len(u) < 40:
                continue
            rdoi = (r.get("DOI") or "").strip() or None
            refs.append({"text": u, "doi": rdoi, "pmid": None, "type": ""})
        if len(refs) < 12:
            continue
        seen.add(doi)
        yr = None
        for k in ("published-print", "published-online", "issued"):
            dp = (it.get(k) or {}).get("date-parts")
            if dp and dp[0]:
                yr = str(dp[0][0])
                break
        out.append({
            "subject": s,
            "doi": doi,
            "title": (it.get("title") or [""])[0],
            "journal": (it.get("container-title") or [""])[0],
            "year": yr or "2012",
            "refs": refs[:20],
        })
        got += 1
    print(f"{s}: {got}", flush=True)
    time.sleep(0.2)

with open("eval/real/fresh_crossref_2010_2013.json", "w") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("FRESH_2010_2013_DONE", len(out), "articles", sum(len(a["refs"]) for a in out), "refs")
