"""Drops generated references whose real title exists in Crossref (title appears verbatim inside the reference). Independent of product code."""
import json, re, time, hashlib, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
def norm(t): return " ".join(re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", re.sub(r"<[^>]+>", " ", t or "")).encode("ascii", "ignore").decode().lower()))
def get(u):
    for i in range(4):
        try: return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "citeguard-eval/1.0"}), timeout=60))
        except Exception: time.sleep(3 * (i + 1))
    return None
def exists(x):
    ref = norm(x["reference"])
    d = get("https://api.crossref.org/works?query.bibliographic=" + urllib.parse.quote(x["reference"][:300]) + "&rows=5")
    if d is None: return None
    for it in d["message"]["items"]:
        for t in it.get("title", []):
            n = norm(t)
            if len(n) > 20 and n in ref: return True
    return False
raw = json.load(open("eval/fabricated_styles_raw.json"))
with ThreadPoolExecutor(3) as p: hits = list(p.map(exists, raw))
keep = [dict(x, split="dev" if int(hashlib.sha256(x["reference"].encode()).hexdigest(), 16) % 2 == 0 else "test") for x, h in zip(raw, hits) if h is False]
print("raw", len(raw), "kept", len(keep), "excluded as existing", sum(h is True for h in hits), "unchecked", sum(h is None for h in hits))
json.dump(keep, open("eval/fabricated_styles.json", "w"), indent=1, ensure_ascii=False)
