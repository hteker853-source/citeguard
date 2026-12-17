"""Rastgele Crossref eserleri, yayıncı verisinden altı biçimde. → eval/styles.json (dev ve test yarıları ayrı eserler)."""
import json, random, re, time, urllib.request, urllib.parse
random.seed(2026)
UA = {"User-Agent": "citeguard-eval/1.0"}
def get(url, raw=False):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                b = r.read().decode("utf-8", "replace"); return b if raw else json.loads(b)["message"]
        except Exception:
            time.sleep(3 * (i + 1))
    return None
STYLES = ["apa", "ieee", "elsevier-vancouver", "harvard-cite-them-right", "modern-language-association", "chicago-author-date"]
def fmt(doi, style):
    try:
        req = urllib.request.Request("https://doi.org/" + doi, headers={**UA, "Accept": f"text/x-bibliography; style={style}"})
        with urllib.request.urlopen(req, timeout=10) as r: s = r.read().decode("utf-8", "replace")
    except Exception:
        return None
    s = re.sub(r"<[^>]+>", "", s).replace("&amp;", "&").strip()
    return re.sub(r"^\s*(\[\d+\]|\d+\.)\s*", "", " ".join(s.split()))
def usable(w):
    t = (w.get("title") or [""])[0]
    return len(t.split()) >= 4 and w.get("author") and all(a.get("family") for a in w["author"][:3]) and w.get("container-title") and w.get("issued", {}).get("date-parts", [[None]])[0][0]

pool = []
while len(pool) < 500:
    m = get("https://api.crossref.org/works?sample=100&filter=type:journal-article,from-pub-date:2000-01-01")
    pool += [w for w in m["items"] if usable(w) and not w.get("update-to")]
    time.sleep(1.5)
    print(len(pool), flush=True)
retr = []
for off in random.sample(range(0, 3000), 3):
    m = get(f"https://api.crossref.org/works?filter=update-type:retraction&rows=40&offset={off}")
    for n in (m or {}).get("items", []):
        for u in n.get("update-to", []):
            if u.get("type") == "retraction" and u.get("DOI", "").lower() != n.get("DOI", "").lower(): retr.append(u["DOI"])
    time.sleep(1.5)
retr = list(dict.fromkeys(retr)); random.shuffle(retr)

def strip_doi(s):
    return re.sub(r"\s*(https?://(dx\.)?doi\.org/\S+|doi:\s*\S+)", "", s, flags=re.I).strip().rstrip(",")

def corrupt(s, w, kind):
    title = (w.get("title") or [""])[0]
    year = str(w["issued"]["date-parts"][0][0])
    base = strip_doi(s)
    if kind == "year":
        return base.replace(year, str(int(year) - random.choice((1, 2, 3)))) if year in base else None
    if kind == "word":
        words = [x for x in re.findall(r"[A-Za-z]{6,}", title)]
        if not words: return None
        old = random.choice(words); new = random.choice(["quantum", "adaptive", "negative", "seasonal", "digital"])
        m = re.search(re.escape(old), base, re.I)
        return base[:m.start()] + new + base[m.end():] if m else None
    if kind == "coauthor":
        if len(w["author"]) < 2: return None
        fam = w["author"][1]["family"]
        return base.replace(fam, random.choice(["Halvorsen", "Okonkwo", "Petrakis", "Lindqvist"]), 1) if fam in base else None
    if kind == "author":
        fam = w["author"][0]["family"]
        return base.replace(fam, random.choice(["Halvorsen", "Okonkwo", "Petrakis", "Lindqvist"]), 1) if fam in base else None

out = []
i = 0
def take():
    global i
    w = pool[i]; i += 1; return w
for split in ("dev", "test"):
    n = 0
    while n < 60:
        w = take(); style = STYLES[n % 6]; s = fmt(w["DOI"], style)
        if not s: continue
        with_doi = n % 2 == 0
        print(split, 'real', n, flush=True)
        out.append(dict(split=split, label="real", style=style, has_doi=with_doi and "doi" in s.lower(), doi=w["DOI"], reference=s if with_doi else strip_doi(s))); n += 1
    kinds = ["year", "word", "coauthor", "author"]; n = 0
    while n < 48:
        w = take(); style = STYLES[(n // 4) % 6]; s = fmt(w["DOI"], style)
        c = s and corrupt(s, w, kinds[n % 4])
        if not c: continue
        out.append(dict(split=split, label="corrupted", corruption=kinds[n % 4], style=style, has_doi=False, doi=w["DOI"], reference=c)); n += 1
    n = 0
    while n < 25 and retr:
        d = retr.pop(); style = STYLES[n % 6]; s = fmt(d, style)
        if not s or len(s) < 40: continue
        out.append(dict(split=split, label="retracted", style=style, has_doi="doi" in s.lower(), doi=d, reference=s)); n += 1
    print(split, len(out), flush=True)
json.dump(out, open("eval/styles.json", "w"), indent=1, ensure_ascii=False)
