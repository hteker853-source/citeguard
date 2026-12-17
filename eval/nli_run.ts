// Runs the product's own NLI scorer (src/engine/semanticScorer.ts) under Node on Colab. Weights are fetched there, never on the server.
import { readFileSync, writeFileSync } from 'node:fs';
import { preloadNliModel, scoreClaimNli, setTransformersLoader, preloadLocalModel, scoreClaimAlignment } from '../src/engine/semanticScorer';
setTransformersLoader(() => import('@huggingface/transformers'));
const file = process.argv[2];
const pairs = JSON.parse(readFileSync(file, 'utf8'));
console.log('nli', await preloadNliModel(), 'minilm', await preloadLocalModel());
for (const p of pairs) {
  const abs = p.abstract || '';
  const n = await scoreClaimNli(p.claim, p.title, abs);
  p.entail = n?.entailment ?? null; p.contra = n?.contradiction ?? null;
  p.minilm = (await scoreClaimAlignment(p.claim, p.title, abs)).score;
}
writeFileSync(process.argv[3], JSON.stringify(pairs));
console.log('done', pairs.length);
