"""Dokunulmamis taze gercek kaynakca kohortu (Europe PMC CC BY, 2018-2021, farkli disiplinler).
Onceki PMC (2022-2025) ve arXiv (2026) kohortlarindan hicbir makale icermez."""
import json, re, time, urllib.parse, urllib.request, xml.etree.ElementTree as ET

SUBJ = [
    "archaeology", "geology seismic", "bioethics law", "hydrology river",
    "microbiology biofilm", "biomechanics gait", "entomology insect",
    "forestry canopy", "oceanography coral", "robotics autonomous",
    "acoustics sound", "demography migration", "history medicine",
    "architecture energy", "virology vaccine", "toxicology heavy metal",
]

def get(url, raw=False):
    for i in range(2):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "citeguard-eval/1.0"}), timeout=12).read()
            return r if raw else json.loads(r)
        except Exception:
            time.sleep(1)
    return None

def txt(e): return re.sub(r"\s+", " ", "".join(e.itertext())).strip()

def ref_text(ref):
    mc = ref.find(".//mixed-citation")
    ec = ref.find(".//element-citation")
    if ec is None: ec = ref.find(".//citation")
    src = mc if mc is not None else ec
    if src is None: return None, None, None
    doi = None; pmid = None
    m = re.search(r"10\.\d{4,9}/[^\s<>\"]+", ET.tostring(ref, encoding="unicode"))
    if m: doi = m.group(0).rstrip(".,;)")
    for pid in ref.iter("pub-id"):
        if pid.get("pub-id-type") == "doi": doi = txt(pid)
        if pid.get("pub-id-type") == "pmid": pmid = txt(pid)
    if mc is not None:
        t = txt(mc)
    else:
        names = []
        for n in ec.iter("name"):
            s, g = n.findtext("surname") or "", n.findtext("given-names") or ""
            names.append(f"{s} {''.join(w[0] for w in g.split())}".strip())
        t = f"{', '.join(names[:6])}. {txt(ec.find('article-title')) if ec.find('article-title') is not None else ''}. {ec.findtext('source') or ''}. {ec.findtext('year') or ''};{ec.findtext('volume') or ''}:{ec.findtext('fpage') or ''}."
    return t, doi, pmid

seen = set()
try:
    for a in json.load(open("eval/real/real_bibs.json")):
        if a.get("pmcid"): seen.add(a["pmcid"])
except Exception:
    pass

out = []
for s in SUBJ:
    q = urllib.parse.quote(f'({s}) AND OPEN_ACCESS:y AND LICENSE:"cc by" AND PUB_YEAR:[2018 TO 2021] AND HAS_REFLIST:y')
    j = get(f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={q}&resultType=lite&pageSize=20&format=json")
    got = 0
    for r in (j or {}).get("resultList", {}).get("result", [])[:6]:
        pmc = r.get("pmcid")
        if not pmc or pmc in seen or got >= 1: continue
        xml = get(f"https://www.ebi.ac.uk/europepmc/webservices/rest/{pmc}/fullTextXML", raw=True)
        if not xml: continue
        try: root = ET.fromstring(xml)
        except Exception: continue
        refs = []
        for ref in root.iter("ref"):
            t, doi, pmid = ref_text(ref)
            kind = (ref.find(".//element-citation") if ref.find(".//element-citation") is not None else ref).get("publication-type") or ""
            if t and len(t) > 40: refs.append({"text": t, "doi": doi, "pmid": pmid, "type": kind})
        if len(refs) < 12: continue
        seen.add(pmc)
        out.append({"subject": s, "pmcid": pmc, "title": r.get("title"), "journal": r.get("journalTitle"), "year": r.get("pubYear"), "refs": refs[:20]})
        got += 1
        time.sleep(0.3)
    print(s, got, flush=True)

json.dump(out, open("eval/real/fresh_pmc_2018_2021.json", "w"), ensure_ascii=False, indent=1)
print("FRESH_DONE", len(out), "articles", sum(len(a["refs"]) for a in out), "refs")
