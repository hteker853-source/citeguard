// FRESH real-world evaluation: bibliographies copied from published open-access articles (Europe PMC, CC BY).
// Run ONCE on frozen code. Usage: node eval/out/real.mjs <bibs.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { extractCitations } from '../src/engine/citationParser';
import { verifySingleCitation } from '../src/engine/verifier';
const [bibsPath, outPath] = [process.argv[2], process.argv[3]];
const bibs = JSON.parse(readFileSync(bibsPath, 'utf8'));
let seed = 20261217; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const PER_ARTICLE = Number(process.env.PER || 10);
const stripDoi = (t: string) => t.replace(/(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S+/gi, '').replace(/\s+/g, ' ').trim();
const jobs: any[] = [];
for (const a of bibs) {
  const refs = [...a.refs].sort(() => rnd() - 0.5).slice(0, PER_ARTICLE);
  const listA = refs.map((r: any) => r.text).join('\n');
  const parsedCount = extractCitations(`References\n${listA}`).length;
  jobs.push({ kind: 'listparse', id: a.pmcid || a.arxiv, subject: a.subject || a.category, n: refs.length, parsed: parsedCount });
  for (const r of refs) for (const variant of ['printed', 'with_doi']) {
    jobs.push({ kind: 'ref', id: a.pmcid || a.arxiv, subject: a.subject || a.category, variant, hasDoi: !!(r.doi || r.arxiv_id), text: variant === 'printed' ? stripDoi(r.text) : (r.doi && !/10\.\d{4,9}\//.test(r.text) ? `${r.text} https://doi.org/${r.doi}` : r.text) });
  }
}
const rows: any[] = []; let next = 0;
async function worker() {
  while (next < jobs.length) {
    const j = jobs[next++];
    if (j.kind === 'listparse') { rows.push(j); continue; }
    const p = extractCitations(`References\n${j.text}`)[0];
    let r: any = p ? await verifySingleCitation(p) : null;
    for (let a = 0; a < 3 && r && r.status === 'UNABLE_TO_VERIFY'; a++) { await new Promise((ok) => setTimeout(ok, 5000 * (a + 1))); r = await verifySingleCitation(p); }
    rows.push({ ...j, status: r ? r.status : 'PARSE_FAILED', issues: r?.issues?.slice(0, 2) ?? [] });
    await new Promise((ok) => setTimeout(ok, 250));
  }
}
await Promise.all([worker(), worker(), worker()]);
function wilson(k: number, n: number) { if (!n) return null; const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return { k, n, rate: +(100 * p).toFixed(1), ci95: [+(100 * Math.max(0, c - w)).toFixed(1), +(100 * Math.min(1, c + w)).toFixed(1)] }; }
const refsOnly = rows.filter((r) => r.kind === 'ref');
const ok = refsOnly.filter((r) => r.status !== 'UNABLE_TO_VERIFY');
const lp = rows.filter((r) => r.kind === 'listparse');
const out: any = { date: new Date().toISOString(), articles: bibs.length, ref_checks: refsOnly.length, unable: refsOnly.length - ok.length,
  list_parse_exact: wilson(lp.filter((r) => r.parsed === r.n).length, lp.length), list_parse_total: { entries: lp.reduce((s, r) => s + r.n, 0), parsed: lp.reduce((s, r) => s + r.parsed, 0) } };
for (const variant of ['printed', 'with_doi']) for (const sub of ['with_id', 'no_id']) {
  const set = ok.filter((r) => r.variant === variant && (sub === 'with_id') === r.hasDoi);
  out[`${variant}__${sub}`] = {
    verified: wilson(set.filter((r) => r.status === 'VERIFIED').length, set.length),
    unverified_not_found: wilson(set.filter((r) => r.status === 'NOT_FOUND').length, set.length),
    mismatch: wilson(set.filter((r) => r.status === 'MISMATCH').length, set.length),
    wrongly_called_fabricated: wilson(set.filter((r) => r.status === 'HALLUCINATED').length, set.length),
    parse_failed: wilson(set.filter((r) => r.status === 'PARSE_FAILED').length, set.length),
    retracted: set.filter((r) => r.status === 'RETRACTED').length,
  };
}
writeFileSync(outPath, JSON.stringify({ metrics: out, rows }, null, 1));
console.log(JSON.stringify(out));
