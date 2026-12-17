// Evaluation on mixed citation styles. Usage: node eval/out/styles.mjs dev|test
import { readFileSync, writeFileSync } from 'node:fs';
import { extractCitations } from '../src/engine/citationParser';
import { verifySingleCitation } from '../src/engine/verifier';

const split = process.argv[2] === 'test' ? 'test' : 'dev';
const items = JSON.parse(readFileSync('eval/styles.json', 'utf8')).filter((x: any) => x.split === split);
const extra = (() => { try { return JSON.parse(readFileSync('eval/fabricated_styles.json', 'utf8')).filter((x: any) => x.split === split); } catch { return []; } })();
const NOTICE = /retraction (notice|note)|withdrawal notice|expression of concern|^\(ed\.\)/i; // notices are not retracted papers
const all = [...items, ...extra].filter((x: any) => !(x.label === 'retracted' && NOTICE.test(x.reference)));
const rows: any[] = [];
let next = 0;
const tokens = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
async function baseline(title: string): Promise<boolean> {
  // naive baseline: accept the reference if Crossref's top hit has a similar title; nothing else is compared
  try {
    const r = await fetch(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(title)}&rows=1`);
    const hit = (await r.json()).message.items[0];
    const a = tokens(title), b = tokens((hit?.title || [''])[0]);
    let i = 0; for (const w of a) if (b.has(w)) i++;
    return a.size > 0 && i / (a.size + b.size - i) >= 0.58;
  } catch { return false; }
}
async function worker() {
  while (next < all.length) {
    const it = all[next++];
    const parsed = extractCitations(`References\n${it.reference}`);
    const p = parsed[0];
    let r = p ? await verifySingleCitation(p) : null;
    for (let a = 0; a < 3 && r && r.status === 'UNABLE_TO_VERIFY'; a++) {
      await new Promise((ok) => setTimeout(ok, 5000 * (a + 1)));
      r = await verifySingleCitation(p);
    }
    rows.push({ label: it.label, style: it.style, corruption: it.corruption, has_doi: it.has_doi, entries: parsed.length, reference: it.reference,
      status: r ? r.status : 'PARSE_FAILED', parsedTitle: p?.title, parsedFirst: p?.firstAuthorLast, issues: r?.issues ?? [],
      baseline_accepts: p ? await baseline(p.title) : false });
    await new Promise((ok) => setTimeout(ok, 200));
  }
}
await Promise.all([worker(), worker(), worker()]);
function wilson(k: number, n: number) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, w = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, rate: +(100 * p).toFixed(1), ci95: [+(100 * Math.max(0, c - w)).toFixed(1), +(100 * Math.min(1, c + w)).toFixed(1)] };
}
const ok = rows.filter((r) => r.status !== 'UNABLE_TO_VERIFY');
const of = (l: string) => ok.filter((r) => r.label === l);
const flagged = (r: any) => r.status !== 'VERIFIED';
const m: any = {
  split, items: all.length, unable: rows.length - ok.length,
  real_verified: wilson(of('real').filter((r) => r.status === 'VERIFIED').length, of('real').length),
  real_wrongly_called_missing: wilson(of('real').filter((r) => ['HALLUCINATED', 'NOT_FOUND'].includes(r.status)).length, of('real').length),
  real_parse_failed: wilson(rows.filter((r) => r.label === 'real' && r.status === 'PARSE_FAILED').length, rows.filter((r) => r.label === 'real').length),
  corrupted_flagged: wilson(of('corrupted').filter(flagged).length, of('corrupted').length),
  corrupted_flagged_by_kind: Object.fromEntries(['year', 'word', 'coauthor', 'author'].map((k) => [k, wilson(of('corrupted').filter((r) => r.corruption === k && flagged(r)).length, of('corrupted').filter((r) => r.corruption === k).length)])),
  corrupted_flagged_by_baseline: wilson(of('corrupted').filter((r) => !r.baseline_accepts).length, of('corrupted').length),
  retracted_detected: wilson(of('retracted').filter((r) => r.status === 'RETRACTED').length, of('retracted').length),
  fabricated_flagged: wilson(of('fabricated').filter(flagged).length, of('fabricated').length),
  fabricated_flagged_by_baseline: wilson(of('fabricated').filter((r) => !r.baseline_accepts).length, of('fabricated').length),
  real_accepted_by_baseline: wilson(of('real').filter((r) => r.baseline_accepts).length, of('real').length),
  by_style_real_verified: Object.fromEntries([...new Set(rows.map((r) => r.style))].filter(Boolean).map((s) => [s, wilson(of('real').filter((r) => r.style === s && r.status === 'VERIFIED').length, of('real').filter((r) => r.style === s).length)])),
};
writeFileSync(`eval/results_styles_${split}.json`, JSON.stringify({ date: new Date().toISOString(), metrics: m, rows }, null, 1));
console.log(JSON.stringify(m));
