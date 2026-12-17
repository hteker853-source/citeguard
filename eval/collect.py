"""Ground-truth toplama: gerçek, bozulmuş ve geri çekilmiş atıflar (Crossref/OpenAlex).
Uydurma atıflar ve iddia cümleleri colab_generate.py ile üretilir."""
import json, random, re, time, urllib.parse, urllib.request

random.seed(2026)
FIELDS = {27: "medicine", 17: "computer science", 31: "physics", 13: "biochemistry",
          20: "economics", 32: "psychology", 22: "engineering", 33: "social sciences"}

def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "citeguard-eval/1.0"})
            return json.load(urllib.request.urlopen(req, timeout=60))
        except Exception as e:
            if i == tries - 1: raise
            time.sleep(3 * (i + 1))

def abstract(inv):
    words = {p: w for w, ps in (inv or {}).items() for p in ps}
    return " ".join(words[i] for i in sorted(words))[:1500]

def apa_name(n):
    parts = n.split()
    return parts[0] if len(parts) == 1 else f"{parts[-1]}, " + " ".join(p[0] + "." for p in parts[:-1])

def apa(authors, year, title, venue, doi):
    names = [apa_name(a) for a in authors[:6]] or ["Unknown"]
    a = names[0] if len(names) == 1 else ", ".join(names[:-1]) + ", & " + names[-1]
    title = re.sub(r"<[^>]+>", "", title).rstrip(".")
    s = f"{a} ({year}). {title}." + (f" {venue}." if venue else "")
    return s + (f" https://doi.org/{doi}" if doi else "")

def record(w):
    doi = (w.get("doi") or "").replace("https://doi.org/", "")
    return dict(doi=doi, title=w.get("title") or "", year=w.get("publication_year"),
                authors=[a["author"]["display_name"] for a in w.get("authorships", [])],
                venue=((w.get("primary_location") or {}).get("source") or {}).get("display_name") or "",
                abstract=abstract(w.get("abstract_inverted_index")))

def sample(field, n, seed):
    url = ("https://api.openalex.org/works?filter=primary_topic.field.id:%d,type:article,has_doi:true,has_abstract:true,"
           "is_retracted:false,language:en,publication_year:2000-2024,cited_by_count:>20&sample=%d&seed=%d&per-page=%d") % (field, n, seed, n)
    out = [record(w) for w in get(url)["results"]]
    return [r for r in out if r["title"] and r["authors"] and 20 <= len(r["title"]) <= 180 and len(r["abstract"]) > 300]

items = []
def add(kind, field, rec, ref_doi, **extra):
    items.append(dict(label=kind, field=field, has_doi=bool(ref_doi), source_doi=rec["doi"],
                      reference=apa(rec["authors"], rec["year"], rec["title"], rec["venue"], ref_doi),
                      title=rec["title"], abstract=rec["abstract"], **extra))

for fid, name in FIELDS.items():
    real = sample(fid, 20, 11)[:13]
    for i, r in enumerate(real):
        add("real", name, r, r["doi"] if i % 2 == 0 else "")
    bad = [r for r in sample(fid, 20, 97) if r["doi"] not in {x["doi"] for x in real}][:5]
    other = sample(fid, 10, 1234)
    for i, r in enumerate(bad):
        c = dict(r); how = ["year", "author", "title", "doi", "year"][i]; ref_doi = r["doi"] if i % 2 == 0 else ""
        if how == "year": c["year"] = r["year"] - random.choice([3, 4, 5, 7])
        if how == "author": c["authors"] = [random.choice(["Morgan Halvorsen", "Priya Ostrowski", "Daniel Ferreira", "Lena Vogt"])] + r["authors"][1:]
        if how == "title":   # iki anlamlı sözcüğü başka alan sözcükleriyle değiştir
            words = r["title"].split(); idx = [j for j, w in enumerate(words) if len(w) > 5]
            donors = [w for o in other for w in o["title"].split() if len(w) > 5]
            for j in random.sample(idx, min(2, len(idx))): words[j] = random.choice(donors)
            c["title"] = " ".join(words)
        if how == "doi": ref_doi = other[0]["doi"]
        add("corrupted", name, c, ref_doi, corruption=how)
    time.sleep(1)

# Geri çekilmişler: Crossref'teki geri çekme bildirimlerinden asıl esere
notices = get("https://api.crossref.org/works?filter=update-type:retraction,from-pub-date:2015-01-01&sample=100")["message"]["items"]
targets = []
for n in notices:
    for u in n.get("update-to", []):
        if u.get("type") == "retraction" and u.get("DOI", "").lower() != n["DOI"].lower(): targets.append(u["DOI"])
got = 0
for doi in dict.fromkeys(targets):
    if got == 40: break
    try: r = record(get("https://api.openalex.org/works/https://doi.org/" + urllib.parse.quote(doi), tries=2))
    except Exception: continue
    if not (r["title"] and r["authors"] and r["year"]): continue
    r["title"] = re.sub(r"^\s*(RETRACTED( ARTICLE)?|WITHDRAWN)\s*[:\-]\s*", "", r["title"], flags=re.I)   # atıfta uyarı yazmaz
    add("retracted", "mixed", r, r["doi"] if got % 2 == 0 else ""); got += 1

json.dump(items, open("eval/ground_truth.json", "w"), indent=1, ensure_ascii=False)
from collections import Counter
print(Counter(i["label"] for i in items), len(items))
