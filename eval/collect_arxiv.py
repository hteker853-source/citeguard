"""arXiv HTML (CC BY lisanslı makaleler) kaynakça toplama. Çıktı: eval/real/arxiv_bibs.json
Her makale için kaynakça listesi yayımlandığı metinle; arXiv kimliği/DOI taşıyan atıflar ayrıca işaretlenir."""
import json, re, time, urllib.request, urllib.parse, xml.etree.ElementTree as ET
CATS = ["cs.CL","cs.CV","cs.LG","math.CO","math.PR","physics.optics","q-bio.NC","econ.GN","stat.ML","astro-ph.GA","cond-mat.mtrl-sci","eess.SP","quant-ph","cs.HC","physics.soc-ph","q-fin.GN","cs.SE","cs.CR"]
def get(u, raw=False):
    for i in range(6):
        try:
            r = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "citeguard-eval/1.0"}), timeout=60).read()
            return r if raw else r.decode("utf8", "replace")
        except Exception:
            time.sleep(6)
    return None
out = []
for c in CATS:
    feed = get(f"http://export.arxiv.org/api/query?search_query=cat:{c}&start=200&max_results=40&sortBy=submittedDate&sortOrder=descending")
    time.sleep(3)
    if not feed: continue
    ns = {"a": "http://www.w3.org/2005/Atom"}
    got = 0
    for e in ET.fromstring(feed).findall("a:entry", ns):
        if got >= 2: break
        aid = re.search(r"abs/([\d.]+)", e.findtext("a:id", "", ns)).group(1)
        title = re.sub(r"\s+", " ", e.findtext("a:title", "", ns)).strip()
        abs_html = get(f"https://arxiv.org/abs/{aid}"); time.sleep(3)
        if not abs_html or "creativecommons.org/licenses/by/" not in abs_html: continue
        lic = re.search(r"creativecommons.org/licenses/(by[\w-]*/[\d.]+)", abs_html).group(1)
        if lic.startswith("by-"): continue   # yalnız düz CC BY
        page = get(f"https://arxiv.org/html/{aid}"); time.sleep(3)
        if not page: continue
        refs = []
        for m in re.finditer(r'<li[^>]*class="ltx_bibitem"[^>]*>(.*?)</li>', page, re.S):
            t = re.sub(r"<[^>]+>", " ", m.group(1)); t = re.sub(r"\s+", " ", t).strip()
            t = re.sub(r"^\[\d+\]\s*", "", t)
            if len(t) > 40: refs.append({"text": t, "arxiv_id": (re.search(r"arXiv:\s*(\d{4}\.\d{4,5})", t) or [None, None])[1], "doi": (re.search(r"10\.\d{4,9}/\S+", t) or [None])[0]})
        if len(refs) < 15: continue
        out.append({"category": c, "arxiv": aid, "title": title, "license": "CC BY " + lic.split("/")[1], "refs": refs[:25]}); got += 1
    print(c, got, flush=True)
json.dump(out, open("eval/real/arxiv_bibs.json", "w"), ensure_ascii=False, indent=1)
print("makale", len(out), "atıf", sum(len(a["refs"]) for a in out))
