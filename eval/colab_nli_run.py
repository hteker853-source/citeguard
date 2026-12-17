import subprocess
def sh(c):
    r = subprocess.run(c, shell=True, capture_output=True, text=True); print((r.stdout + r.stderr)[-1500:])
sh("node --version || (apt-get -qq install -y nodejs npm >/dev/null 2>&1; node --version)")
sh("cd /content && mkdir -p w && cd w && npm init -y >/dev/null && npm i @huggingface/transformers@3.4.0 esbuild 2>&1 | tail -2")
sh("cd /content/w && mkdir -p src/engine eval && cp /content/semanticScorer.ts src/engine/ && cp /content/nli_run.ts eval/ && ./node_modules/.bin/esbuild eval/nli_run.ts --bundle --platform=node --format=esm --external:@huggingface/transformers --outfile=nli.mjs --log-level=warning && node nli.mjs /content/all_pairs.json /content/scored.json")
