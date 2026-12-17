import json, torch
from transformers import AutoModel, AutoModelForCausalLM, AutoTokenizer
M = "Qwen/Qwen2.5-7B-Instruct"
tok = AutoTokenizer.from_pretrained(M); llm = AutoModelForCausalLM.from_pretrained(M, torch_dtype=torch.float16, device_map="cuda")
pairs = [p for p in json.load(open("/content/claim_pairs.json")) if p["support"] and p["split"] == "test"]
for p in pairs:
    x = tok.apply_chat_template([{"role": "user", "content": "Rewrite this sentence so that it states the OPPOSITE finding about the same topic, keeping the same terms. Output only the sentence.\n" + p["claim"]}],
                                add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
    y = llm.generate(**x, max_new_tokens=90, do_sample=False, pad_token_id=tok.eos_token_id)
    p["contradiction"] = tok.decode(y[0][x["input_ids"].shape[1]:], skip_special_tokens=True).strip().split("\n")[0]
E5 = "sentence-transformers/all-MiniLM-L6-v2"
t2 = AutoTokenizer.from_pretrained(E5); m2 = AutoModel.from_pretrained(E5).eval()
def emb(t):
    x = t2(t, return_tensors="pt", truncation=True, max_length=512)
    with torch.no_grad(): h = m2(**x).last_hidden_state[0].mean(0)
    return h / h.norm()
for p in pairs:
    p["minilm_contra"] = round(100 * max(0.0, float(emb(p["contradiction"][:512]) @ emb((p["title"] + ". " + p["abstract"])[:1024]))))
json.dump(pairs, open("/content/contra.json", "w"), indent=1)
print("done", len(pairs))
