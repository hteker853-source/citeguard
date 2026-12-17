// İddia-kaynak uyumu: doğru eşleşme (iddia kendi özetiyle) ve yanlış eşleşme (aynı alandaki başka özetle).
import { readFileSync, writeFileSync } from 'node:fs';
import { scoreClaimAlignment } from '../src/engine/semanticScorer';
const truth = JSON.parse(readFileSync('eval/ground_truth.json', 'utf8'));
const { claims } = JSON.parse(readFileSync('eval/generated.json', 'utf8'));
const byDoi = new Map(truth.map((t: any) => [t.source_doi, t]));
const pairs: any[] = [];
claims.forEach((c: any, i: number) => {
  const own: any = byDoi.get(c.source_doi);
  const peers = claims.filter((o: any) => o.field === c.field && o.source_doi !== c.source_doi);
  const other: any = byDoi.get(peers[i % peers.length].source_doi);
  for (const [t, support] of [[own, 1], [other, 0]] as const)
    pairs.push({ split: i % 2 ? 'test' : 'dev', support, claim: c.claim, title: t.title, abstract: t.abstract });
});
for (const p of pairs) p.lexical = (await scoreClaimAlignment(p.claim, p.title, p.abstract)).score;
writeFileSync('eval/claim_pairs.json', JSON.stringify(pairs));
console.log(pairs.length);
