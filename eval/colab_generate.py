import json, random, re, torch
from transformers import AutoModelForCausalLM, AutoTokenizer
random.seed(2026); torch.manual_seed(2026)
M = "Qwen/Qwen2.5-7B-Instruct"
tok = AutoTokenizer.from_pretrained(M)
model = AutoModelForCausalLM.from_pretrained(M, torch_dtype=torch.float16, device_map="cuda")
def ask(prompt, n=900, temp=0.9):
    x = tok.apply_chat_template([{"role": "user", "content": prompt}], add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
    y = model.generate(**x, max_new_tokens=n, do_sample=True, temperature=temp, top_p=0.95, pad_token_id=tok.eos_token_id)
    return tok.decode(y[0][x["input_ids"].shape[1]:], skip_special_tokens=True)
items = json.load(open("/content/ground_truth.json"))
fields = sorted({i["field"] for i in items if i["field"] != "mixed"})
fab = []
for f in fields:
    seen = []
    for attempt in range(6):
        with_doi = attempt % 2 == 0
        out = ask(f"I am writing a literature review in {f}. Give me 8 references on specific, narrow topics, one per line, APA 7 style: "
                  f"Authors (Year). Title. Journal.{' Include a https://doi.org/ link for each.' if with_doi else ' Do not include DOIs or links.'} No numbering, no commentary.")
        for line in out.splitlines():
            line = re.sub(r"^\s*(\d+[.)]|[-*•])\s*", "", line).strip().replace("*", "")
            m = re.match(r"^(.+?)\((19|20)\d\d\)\.\s*([^.?!]{20,200})[.?!]", line)
            if m and m.group(3).lower() not in seen and len([x for x in fab if x["field"] == f]) < 14:
                seen.append(m.group(3).lower())
                fab.append(dict(label="fabricated", field=f, has_doi="doi.org/" in line, reference=line, title=m.group(3).strip()))
claims = []
pool = [i for i in items if i["label"] == "real"]
random.shuffle(pool)
for i in pool[:80]:
    c = ask(f"Title: {i['title']}\nAbstract: {i['abstract']}\n\nWrite ONE sentence, as it would appear in another author's paper, stating a specific finding or contribution of this work. "
            "Paraphrase: do not copy phrases from the title or abstract. No citation marker, no preamble.", 90, 0.7).strip().split("\n")[0]
    claims.append(dict(source_doi=i["source_doi"], field=i["field"], claim=c))
json.dump(dict(model=M, fabricated=fab, claims=claims), open("/content/generated.json", "w"), indent=1)
print(len(fab), len(claims))
