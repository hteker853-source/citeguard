import json, torch
from transformers import AutoModel, AutoTokenizer
M = "sentence-transformers/all-MiniLM-L6-v2"
tok = AutoTokenizer.from_pretrained(M); model = AutoModel.from_pretrained(M).eval()
def emb(t):
    x = tok(t, return_tensors="pt", truncation=True, max_length=512)
    with torch.no_grad(): h = model(**x).last_hidden_state[0].mean(0)
    return h / h.norm()
pairs = json.load(open("/content/claim_pairs.json"))
for p in pairs:
    p["minilm"] = round(100 * max(0.0, float(emb(p["claim"][:512]) @ emb((p["title"] + ". " + p["abstract"])[:1024]))))
res = {}
for m in ("lexical", "minilm"):
    dev = [p for p in pairs if p["split"] == "dev"]; test = [p for p in pairs if p["split"] == "test"]
    acc = lambda d, t: sum((p[m] >= t) == bool(p["support"]) for p in d)
    t = max(range(0, 101), key=lambda t: acc(dev, t))
    pos = [p[m] for p in test if p["support"]]; neg = [p[m] for p in test if not p["support"]]
    auc = sum((a > b) + 0.5 * (a == b) for a in pos for b in neg) / (len(pos) * len(neg))
    res[m] = dict(threshold_from_dev=t, test_n=len(test), test_correct=acc(test, t), test_accuracy=round(100 * acc(test, t) / len(test), 1), test_auc=round(auc, 3),
                  unsupported_caught=sum(v < t for v in neg), unsupported_n=len(neg), supported_passed=sum(v >= t for v in pos), supported_n=len(pos))
print("RESULT" + json.dumps(res))
