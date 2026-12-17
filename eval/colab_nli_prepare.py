# GPU part: opposite-finding rewrites for the DEV claims too (thresholds must be chosen on dev), then merge all pairs.
import json, torch
from transformers import AutoModelForCausalLM, AutoTokenizer
M = "Qwen/Qwen2.5-7B-Instruct"
tok = AutoTokenizer.from_pretrained(M); llm = AutoModelForCausalLM.from_pretrained(M, torch_dtype=torch.float16, device_map="cuda")
pairs = json.load(open("/content/claim_pairs.json"))
test_contra = json.load(open("/content/claim_contradictions.json"))
out = []
for p in pairs:
    if p["support"] and p["split"] == "dev":
        x = tok.apply_chat_template([{"role": "user", "content": "Rewrite this sentence so that it states the OPPOSITE finding about the same topic, keeping the same terms. Output only the sentence.\n" + p["claim"]}],
                                    add_generation_prompt=True, return_tensors="pt", return_dict=True).to("cuda")
        y = llm.generate(**x, max_new_tokens=90, do_sample=False, pad_token_id=tok.eos_token_id)
        out.append(dict(p, kind="contradiction", support=0, claim=tok.decode(y[0][x["input_ids"].shape[1]:], skip_special_tokens=True).strip().split("\n")[0]))
for p in pairs: out.append(dict(p, kind="support" if p["support"] else "wrong_source"))
for p in test_contra: out.append(dict(p, kind="contradiction", support=0, claim=p["contradiction"]))
json.dump(out, open("/content/all_pairs.json", "w"))
print("pairs", len(out))
