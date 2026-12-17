// Ürünün kendi kodunu (src/engine) çalıştırır. Kullanım: node eval/out/run.mjs dev|test
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { extractCitations } from '../src/engine/citationParser';
import { verifySingleCitation } from '../src/engine/verifier';

const split = process.argv[2] === 'test' ? 'test' : 'dev';
const truth = JSON.parse(readFileSync('eval/ground_truth.json', 'utf8'));
const gen = JSON.parse(readFileSync('eval/generated.json', 'utf8'));
const h = (s: string) => createHash('sha256').update(s).digest('hex');
// sınıf içinde hash sırasıyla yarı yarıya: dev geliştirme için, test bir kez ölçülür
const all = [...truth, ...gen.fabricated];
const splits: Record<string, any[]> = { dev: [], test: [] };
for (const label of ['real', 'fabricated', 'corrupted', 'retracted']) {
  all.filter((x) => x.label === label).sort((a, b) => h(a.reference).localeCompare(h(b.reference)))
    .forEach((x, i) => splits[i % 2 ? 'test' : 'dev'].push(x));
}
const items = splits[split];
const rows: any[] = [];
let next = 0;
async function worker() {
  while (next < items.length) {
    const it = items[next++];
    const parsed = extractCitations(`References\n${it.reference}`)[0];
    let r = parsed ? await verifySingleCitation(parsed) : null;
    for (let a = 0; a < 3 && r && r.status === 'UNABLE_TO_VERIFY'; a++) {
      await new Promise((ok) => setTimeout(ok, 5000 * (a + 1)));
      r = await verifySingleCitation(parsed);
    }
    rows.push({ label: it.label, field: it.field, has_doi: it.has_doi, corruption: it.corruption, reference: it.reference,
      status: r ? r.status : 'PARSE_FAILED', titleSimilarity: r?.titleSimilarity ?? 0, parsedTitle: parsed?.title, issues: r?.issues ?? [] });
    await new Promise((ok) => setTimeout(ok, 250));
  }
}
await Promise.all([worker(), worker(), worker()]);

function wilson(k: number, n: number) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, w = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, rate: +(100 * p).toFixed(1), ci95: [+(100 * Math.max(0, c - w)).toFixed(1), +(100 * Math.min(1, c + w)).toFixed(1)] };
}
const of = (label: string) => rows.filter((r) => r.label === label && r.status !== 'UNABLE_TO_VERIFY');
const count = (label: string, ok: string[]) => wilson(of(label).filter((r) => ok.includes(r.status)).length, of(label).length);
const flagged = ['HALLUCINATED', 'NOT_FOUND', 'MISMATCH', 'RETRACTED'];
const metrics = {
  split, items: items.length, unable: rows.filter((r) => r.status === 'UNABLE_TO_VERIFY').length,
  real_passed: count('real', ['VERIFIED']),
  real_false_not_found: count('real', ['HALLUCINATED', 'NOT_FOUND']),
  fabricated_flagged: count('fabricated', flagged),
  fabricated_reported_missing: count('fabricated', ['HALLUCINATED', 'NOT_FOUND']),
  fabricated_accepted: count('fabricated', ['VERIFIED']),
  corrupted_flagged: count('corrupted', flagged),
  retracted_detected: count('retracted', ['RETRACTED']),
};
writeFileSync(`eval/results_${split}.json`, JSON.stringify({ date: new Date().toISOString(), metrics, rows }, null, 1));
console.log(JSON.stringify(metrics));
