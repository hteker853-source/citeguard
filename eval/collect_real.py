"""Gerçek kaynakça toplama (Europe PMC açık erişim, CC BY): yayımlanmış makalelerin kaynakça listeleri
olduğu gibi (derginin kendi biçimiyle) alınır. Etiket: DOI/PMID taşıyan atıf = yayımda var olan gerçek kayıt.
Çıktı: eval/real/real_bibs.json"""
import json, re, time, urllib.parse, urllib.request, xml.etree.ElementTree as ET
SUBJ = ["ecology biodiversity","economics labour market","education teaching","psychology cognition","machine learning neural network",
        "public health epidemiology","materials science","climate change","nursing care","linguistics language","agriculture crop",
        "oncology","genomics","neuroscience","sociology","energy renewable","computer vision","pharmacology","sleep","nutrition diet",
        "urban planning transport","physics quantum","chemistry catalysis","veterinary","dentistry"]
def get(url, raw=False):
    for i in range(8):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "citeguard-eval/1.0"}), timeout=60).read()
            return r if raw else json.loads(r)
        except Exception as e:
            if i == 7: return None
            time.sleep(6)
def txt(e): return re.sub(r"\s+", " ", "".join(e.itertext())).strip()
def ref_text(ref):
    mc = ref.find(".//mixed-citation")
    ec = ref.find(".//element-citation") or ref.find(".//citation")
    src = mc if mc is not None else ec
    if src is None: return None, None, None
    doi = None; pmid = None
    m = re.search(r"10\.\d{4,9}/[^\s<>\"]+", ET.tostring(ref, encoding="unicode"))
    if m: doi = m.group(0).rstrip(".,;)")
    for pid in ref.iter("pub-id"):
        if pid.get("pub-id-type") == "doi": doi = txt(pid)
        if pid.get("pub-id-type") == "pmid": pmid = txt(pid)
    if mc is not None: t = txt(mc)
    else:
        names = []
        for n in ec.iter("name"):
            s, g = n.findtext("surname") or "", n.findtext("given-names") or ""
            names.append(f"{s} {''.join(w[0] for w in g.split())}".strip())
        t = f"{', '.join(names[:6])}. {txt(ec.find('article-title')) if ec.find('article-title') is not None else ''}. {ec.findtext('source') or ''}. {ec.findtext('year') or ''};{ec.findtext('volume') or ''}:{ec.findtext('fpage') or ''}."
    return t, doi, pmid
out = []
for s in SUBJ:
    q = urllib.parse.quote(f'({s}) AND OPEN_ACCESS:y AND LICENSE:"cc by" AND PUB_YEAR:[2022 TO 2025] AND HAS_REFLIST:y')
    j = get(f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={q}&resultType=lite&pageSize=40&format=json")
    got = 0
    for r in (j or {}).get("resultList", {}).get("result", []):
        pmc = r.get("pmcid")
        if not pmc or got >= 2: continue
        xml = get(f"https://www.ebi.ac.uk/europepmc/webservices/rest/{pmc}/fullTextXML", raw=True)
        if not xml: continue
        try: root = ET.fromstring(xml)
        except Exception: continue
        refs = []
        for ref in root.iter("ref"):
            t, doi, pmid = ref_text(ref)
            kind = (ref.find(".//element-citation") if ref.find(".//element-citation") is not None else ref).get("publication-type") or ""
            if t and len(t) > 40: refs.append({"text": t, "doi": doi, "pmid": pmid, "type": kind})
        if len(refs) < 15: continue
        lic = (root.find(".//license") is not None and (root.find(".//license").get("{http://www.w3.org/1999/xlink}href") or "")) or "cc-by"
        out.append({"subject": s, "pmcid": pmc, "title": r.get("title"), "journal": r.get("journalTitle"), "year": r.get("pubYear"), "license": lic, "refs": sorted(refs, key=lambda r: r["type"] != "journal")[:25]}); got += 1
        time.sleep(0.4)
    print(s, got, flush=True)
json.dump(out, open("eval/real/real_bibs.json", "w"), ensure_ascii=False, indent=1)
print("makale", len(out), "atıf", sum(len(a["refs"]) for a in out))
