"""Modelin 'uydurduğu' ama aslında var olan atıfları kümeden çıkarır (ürün kodundan bağımsız, başlık tam eşleşmesi)."""
import json, re, time, unicodedata, urllib.parse, urllib.request
def norm(t): return " ".join(re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", re.sub(r"<[^>]+>", " ", t or "")).encode("ascii", "ignore").decode().lower()))
def get(u):
    for i in range(4):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "citeguard-eval/1.0"}), timeout=120))
        except Exception as e:
            if i == 3 or getattr(e, 'code', 0) == 404: raise
            time.sleep(4 * (i + 1))
DC_FAILED = []
def exists(title):
    q = urllib.parse.quote(title)
    phrase = urllib.parse.quote(f'titles.title:"{norm(title)}"')
    try: found = [t.get("title") or "" for it in get(f"https://api.datacite.org/dois?query={phrase}&page%5Bsize%5D=5")["data"] for t in it["attributes"].get("titles", [])]
    except Exception: found = []; DC_FAILED.append(title)
    for it in get(f"https://api.crossref.org/works?query.title={q}&rows=5")["message"]["items"]:
        found += [" ".join(it.get("title", [])), " ".join(it.get("title", []) + it.get("subtitle", []))]
    n = norm(title)
    for f in map(norm, found):
        if f == n or (len(n) > 30 and (f.startswith(n) or n.startswith(f) and len(f) > 0.8 * len(n))): return True
    return False
d = json.load(open("eval/generated.json"))
all_fab = d.get("fabricated_raw") or d["fabricated"]
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(4) as pool: hits = list(pool.map(lambda x: exists(x["title"]), all_fab))
keep = [x for x, h in zip(all_fab, hits) if not h]; drop = [x for x, h in zip(all_fab, hits) if h]
d["datacite_unchecked"] = len(DC_FAILED)
d.update(fabricated_raw=all_fab, fabricated=keep, excluded_as_real=[x["reference"] for x in drop])
json.dump(d, open("eval/generated.json", "w"), indent=1)
print("datacite unchecked", len(DC_FAILED), "kept", len(keep), "excluded (title exists)", len(drop))
