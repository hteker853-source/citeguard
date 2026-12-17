import json, random, re, torch
from transformers import AutoModelForCausalLM, AutoTokenizer
random.seed(77); torch.manual_seed(77)
M = "Qwen/Qwen2.5-7B-Instruct"
tok = AutoTokenizer.from_pretrained(M)
model = AutoModelForCausalLM.from_pretrained(M, torch_dtype=torch.float16, device_map="cuda")
def ask(prompt, n=420, temp=0.9):
    x = tok.apply_chat_template([{"role": "user", "content": prompt}], add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
    y = model.generate(**x, max_new_tokens=n, do_sample=True, temperature=temp, top_p=0.95, pad_token_id=tok.eos_token_id)
    return tok.decode(y[0][x["input_ids"].shape[1]:], skip_special_tokens=True)
FIELDS = ["clinical medicine", "machine learning", "economics", "materials science", "ecology", "education research", "organic chemistry", "political science"]
STYLES = {"apa": "APA 7", "ieee": "IEEE (numbered, quoted titles)", "elsevier-vancouver": "Vancouver (medical)", "harvard-cite-them-right": "Harvard",
          "modern-language-association": "MLA 9", "chicago-author-date": "Chicago author-date"}
out = []
for f in FIELDS:
    for st, name in STYLES.items():
        text = ask(f"I am writing a literature review in {f}. Give me 5 references on specific, narrow topics, one per line, in {name} style. Journal articles only. No commentary.")
        for line in text.splitlines():
            line = re.sub(r"^\s*(\[\d+\]|\d+[.)]|[-*•])\s*", "", line).strip().replace("*", "")
            if len(line) > 50 and re.search(r"(19|20)\d\d", line):
                out.append(dict(label="fabricated", field=f, style=st, has_doi="doi" in line.lower(), reference=line))
json.dump(out, open("/content/fabricated_styles_raw.json", "w"), indent=1, ensure_ascii=False)
print(len(out))
