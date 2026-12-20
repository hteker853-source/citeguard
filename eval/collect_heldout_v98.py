"""Held-out list: collected after the v9.8 code was frozen (commit in eval/real/frozen_commit_heldout_v98.txt).
Twelve disciplines and no article or reference DOI that appears in any earlier cohort. Run once; nothing was tuned on it."""
import glob, json, time, urllib.parse, urllib.request

MAILTO = "265907797+hteker853-source@users.noreply.github.com"
SUBJ = ["hydrology groundwater recharge", "sociolinguistics dialect variation", "tribology lubricant wear",
        "entomology pollinator decline", "labour economics minimum wage", "nursing pressure ulcer prevention",
        "astrophysics exoplanet transit", "food science fermentation lactobacillus", "urban planning walkability",
        "polymer biodegradable packaging", "educational psychology self-regulation", "veterinary mastitis dairy"]

def used():
    s = set()
    for f in glob.glob("eval/real/*.json"):
        if "heldout" in f:
            continue
        def walk(x):
            if isinstance(x, dict):
                for k, v in x.items():
                    if k.lower() == "doi" and isinstance(v, str):
                        s.add(v.lower().strip())
                    walk(v)
            elif isinstance(x, list):
                for v in x:
                    walk(v)
        walk(json.load(open(f)))
    return s

def get(url):
    for _ in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": f"CiteGuard-Eval/1.0 (mailto:{MAILTO})"})
            return json.loads(urllib.request.urlopen(req, timeout=30).read())
        except Exception:
            time.sleep(2)
    return None

seen, out = used(), []
for s in SUBJ:
    j = get(f"https://api.crossref.org/works?query={urllib.parse.quote(s)}&filter=has-references:true,from-pub-date:2019-01-01,until-pub-date:2024-12-31,type:journal-article&rows=60&mailto={urllib.parse.quote(MAILTO)}")
    got = 0
    for it in (j or {}).get("message", {}).get("items", []):
        doi = (it.get("DOI") or "").lower()
        if got >= 2 or not doi or doi in seen:
            continue
        refs = []
        for r in it.get("reference") or []:
            u = " ".join((r.get("unstructured") or "").split())
            d = (r.get("DOI") or "").strip()
            if len(u) >= 40 and d and d.lower() not in seen:
                refs.append({"text": u, "doi": d, "pmid": None, "type": ""})
        if len(refs) < 12:
            continue
        seen.add(doi)
        seen.update(r["doi"].lower() for r in refs)
        out.append({"subject": s, "pmcid": doi, "doi": doi, "title": (it.get("title") or [""])[0], "refs": refs})
        got += 1
    print(f"{s}: {got}", flush=True)

json.dump(out, open("eval/real/heldout_v98.json", "w"), ensure_ascii=False, indent=1)
print("articles", len(out), "doi refs", sum(len(a["refs"]) for a in out))
