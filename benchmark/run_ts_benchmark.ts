/**
 * CiteGuard — Reproducible TypeScript Benchmark Runner
 * Executes the EXACT production verification engine (`src/engine/verifier.ts`)
 * and semantic alignment scorer (`src/engine/semanticScorer.ts`) directly on the
 * held-out test set (`benchmark/dataset_test.json`) and claim-abstract alignment set.
 *
 * Usage:
 *   npm run benchmark
 */
import fs from 'node:fs';
import path from 'node:path';
import { verifyCitation, type VerificationStatus } from '../src/engine/verifier';
import { scoreClaimAlignment } from '../src/engine/semanticScorer';
import type { ParsedCitation } from '../src/engine/citationParser';

interface DatasetItem {
  id: string;
  expected: VerificationStatus;
  category: string;
  title: string;
  authors: string;
  firstAuthorLast: string;
  year: number;
  doi: string | null;
  domain: string;
}

interface ClaimPair {
  id: string;
  expectedAligned: boolean;
  domain: string;
  claim: string;
  title: string;
  abstract: string;
}

function wilsonCI(successes: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0];
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [
    Math.round(Math.max(0, center - margin) * 1000) / 10,
    Math.round(Math.min(1, center + margin) * 1000) / 10,
  ];
}

function pct(num: number, den: number): number {
  return den === 0 ? 0 : Math.round((num / den) * 1000) / 10;
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runCitationBenchmark(datasetPath: string, outPath: string, splitName: string) {
  const items: DatasetItem[] = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));
  console.log(`\n[CiteGuard TS Benchmark] Running ${splitName} (${items.length} citations) via REAL src/engine/verifier.ts...`);

  const rows: any[] = [];
  let correct4 = 0;
  let unableCount = 0;
  let tpAnom = 0, fpAnom = 0, tnAnom = 0, fnAnom = 0;
  let retTotal = 0, retHit = 0;
  let hallTotal = 0, hallHit = 0;
  let trapTotal = 0, trapHit = 0;
  const byCategory: Record<string, { total: number; correct: number }> = {};

  const t0 = Date.now();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const parsed: ParsedCitation = {
      id: it.id,
      raw: `${it.authors} (${it.year}). ${it.title}.${it.doi ? ` https://doi.org/${it.doi}` : ''}`,
      title: it.title,
      authors: it.authors,
      year: it.year,
      doi: it.doi || undefined,
      arxivId: undefined,
      contextSnippet: '',
      inTextKey: `${it.firstAuthorLast} (${it.year})`,
    };

    const res = await verifyCitation(parsed);
    const pred = res.status;
    if (pred === 'UNABLE_TO_VERIFY') unableCount++;

    const exact = pred === it.expected;
    if (exact) correct4++;

    byCategory[it.category] = byCategory[it.category] || { total: 0, correct: 0 };
    byCategory[it.category].total++;
    if (exact) byCategory[it.category].correct++;

    // Anomaly definition: any non-VERIFIED citation (HALLUCINATED, RETRACTED, or MISMATCH)
    // excluding transient UNABLE_TO_VERIFY network failures from false accusations
    const expAnom = it.expected !== 'VERIFIED';
    const predAnom = pred === 'HALLUCINATED' || pred === 'RETRACTED' || pred === 'MISMATCH';
    if (expAnom && predAnom) tpAnom++;
    else if (!expAnom && predAnom) fpAnom++;
    else if (!expAnom && !predAnom) tnAnom++;
    else fnAnom++;

    if (it.expected === 'RETRACTED') {
      retTotal++;
      if (pred === 'RETRACTED') retHit++;
    }
    if (it.expected === 'HALLUCINATED') {
      hallTotal++;
      if (pred === 'HALLUCINATED') hallHit++;
    }
    if (it.category === 'hallucinated_real_doi_fake_title') {
      trapTotal++;
      if (pred === 'HALLUCINATED') trapHit++;
    }

    rows.push({
      id: it.id,
      domain: it.domain,
      category: it.category,
      expected: it.expected,
      predicted: pred,
      exact,
      confidence: res.confidence,
      titleSim: res.titleSimilarity,
      source: res.source,
    });

    if ((i + 1) % 20 === 0 || i === items.length - 1) {
      console.log(`  Progress ${i + 1}/${items.length} | 4-class exact: ${correct4}/${i + 1} (${pct(correct4, i + 1)}%)`);
    }
    // Gentle polite pacing for Crossref/OpenAlex public APIs
    await sleep(160);
  }

  const elapsedSec = Math.round((Date.now() - t0) / 100) / 10;
  const n = items.length;
  const precision = pct(tpAnom, tpAnom + fpAnom);
  const recall = pct(tpAnom, tpAnom + fnAnom);
  const f1 = precision + recall > 0 ? Math.round((2 * precision * recall / (precision + recall)) * 10) / 10 : 0;
  const fpr = pct(fpAnom, fpAnom + tnAnom);

  const summary = {
    split: splitName,
    engine: 'src/engine/verifier.ts (TypeScript production engine)',
    timestamp: new Date().toISOString(),
    n,
    elapsedSeconds: elapsedSec,
    unableToVerifyCount: unableCount,
    anomalyDefinition: 'Binary anomaly = {HALLUCINATED, RETRACTED, MISMATCH} vs clean {VERIFIED}. UNABLE_TO_VERIFY is never counted as an accusation.',
    metrics: {
      fourClassAccuracy: { value: pct(correct4, n), ci95: wilsonCI(correct4, n), numerator: correct4, denominator: n },
      anomalyPrecision: { value: precision, ci95: wilsonCI(tpAnom, tpAnom + fpAnom), numerator: tpAnom, denominator: tpAnom + fpAnom },
      anomalyRecall: { value: recall, ci95: wilsonCI(tpAnom, tpAnom + fnAnom), numerator: tpAnom, denominator: tpAnom + fnAnom },
      anomalyF1: f1,
      falsePositiveRate: { value: fpr, ci95: wilsonCI(fpAnom, fpAnom + tnAnom), numerator: fpAnom, denominator: fpAnom + tnAnom },
      retractionRecall: { value: pct(retHit, retTotal), ci95: wilsonCI(retHit, retTotal), numerator: retHit, denominator: retTotal },
      hallucinationRecall: { value: pct(hallHit, hallTotal), ci95: wilsonCI(hallHit, hallTotal), numerator: hallHit, denominator: hallTotal },
      realDoiFakeTitleTrapRecall: { value: pct(trapHit, trapTotal), ci95: wilsonCI(trapHit, trapTotal), numerator: trapHit, denominator: trapTotal },
    },
    byCategory,
    rows,
  };

  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
  console.log(`\n=== ${splitName.toUpperCase()} SUMMARY (N=${n}, ${elapsedSec}s) ===`);
  console.log(`  4-Class Accuracy:        ${summary.metrics.fourClassAccuracy.value}% (95% CI: ${summary.metrics.fourClassAccuracy.ci95.join('–')}%)`);
  console.log(`  Anomaly Precision:       ${summary.metrics.anomalyPrecision.value}% (95% CI: ${summary.metrics.anomalyPrecision.ci95.join('–')}%)`);
  console.log(`  Anomaly Recall:          ${summary.metrics.anomalyRecall.value}% (95% CI: ${summary.metrics.anomalyRecall.ci95.join('–')}%)`);
  console.log(`  Anomaly F1:              ${summary.metrics.anomalyF1}%`);
  console.log(`  False Positive Rate:     ${summary.metrics.falsePositiveRate.value}% (95% CI: ${summary.metrics.falsePositiveRate.ci95.join('–')}%)`);
  console.log(`  Retraction Recall:       ${summary.metrics.retractionRecall.value}% (${retHit}/${retTotal}, 95% CI: ${summary.metrics.retractionRecall.ci95.join('–')}%)`);
  console.log(`  Hallucination Recall:    ${summary.metrics.hallucinationRecall.value}% (${hallHit}/${hallTotal}, 95% CI: ${summary.metrics.hallucinationRecall.ci95.join('–')}%)`);
  console.log(`  Real-DOI+Fake-Title:     ${summary.metrics.realDoiFakeTitleTrapRecall.value}% (${trapHit}/${trapTotal})`);
  console.log(`  Saved -> ${outPath}`);
}

async function runClaimAlignmentBenchmark(claimPath: string, outPath: string) {
  if (!fs.existsSync(claimPath)) return;
  const pairs: ClaimPair[] = JSON.parse(fs.readFileSync(claimPath, 'utf-8'));
  let correct = 0, tp = 0, fp = 0, tn = 0, fn = 0;
  const rows: any[] = [];

  for (const pair of pairs) {
    const res = await scoreClaimAlignment(pair.claim, pair.abstract, pair.title, false);
    const predAligned = res.aligned;
    const ok = predAligned === pair.expectedAligned;
    if (ok) correct++;
    if (pair.expectedAligned && predAligned) tp++;
    else if (!pair.expectedAligned && predAligned) fp++;
    else if (!pair.expectedAligned && !predAligned) tn++;
    else fn++;
    rows.push({
      id: pair.id,
      domain: pair.domain,
      expectedAligned: pair.expectedAligned,
      predictedAligned: predAligned,
      score: res.score,
      method: res.method,
      ok,
    });
  }

  const n = pairs.length;
  const out = {
    engine: 'src/engine/semanticScorer.ts (lexical-cosine baseline, threshold=28%)',
    timestamp: new Date().toISOString(),
    n,
    accuracy: { value: pct(correct, n), ci95: wilsonCI(correct, n), numerator: correct, denominator: n },
    precision: { value: pct(tp, tp + fp), ci95: wilsonCI(tp, tp + fp), numerator: tp, denominator: tp + fp },
    recall: { value: pct(tp, tp + fn), ci95: wilsonCI(tp, tp + fn), numerator: tp, denominator: tp + fn },
    rows,
  };
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`\n=== CLAIM-ABSTRACT ALIGNMENT BENCHMARK (N=${n}) ===`);
  console.log(`  Accuracy:  ${out.accuracy.value}% (95% CI: ${out.accuracy.ci95.join('–')}%)`);
  console.log(`  Precision: ${out.precision.value}% | Recall: ${out.recall.value}%`);
  console.log(`  Saved -> ${outPath}`);
}

async function main() {
  const dir = path.resolve(process.cwd(), 'benchmark');
  const split = process.argv[2] || 'test';
  if (split === 'dev' || split === 'all') {
    await runCitationBenchmark(path.join(dir, 'dataset_dev.json'), path.join(dir, 'results_dev.json'), 'dev');
  }
  if (split === 'test' || split === 'all') {
    await runCitationBenchmark(path.join(dir, 'dataset_test.json'), path.join(dir, 'results_test.json'), 'held_out_test');
  }
  await runClaimAlignmentBenchmark(path.join(dir, 'claim_alignment_test.json'), path.join(dir, 'results_claim_alignment.json'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
