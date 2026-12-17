import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Ban, Check, Copy, Cpu, Download, ExternalLink, HelpCircle, Loader2, Lock, SearchX,
  ShieldCheck, Sparkles, Upload, WifiOff, XCircle,
} from 'lucide-react';
import { DEMO_PRESETS } from './engine/presets';
import { bibtexToReferences, extractCitations, ParsedCitation } from './engine/citationParser';
import { OPENALEX_KEY_STORAGE, verifySingleCitation, VerificationResult, VerificationStatus } from './engine/verifier';
import { extractTextFromFile } from './engine/fileParser';
import { preloadLocalModel, getSemanticModelStatus, preloadNliModel, getNliStatus } from './engine/semanticScorer';
import { isContradiction } from './engine/verifier';
import evaluation from '../eval/results_styles_test.json';
import claimEval from '../eval/results_nli.json';

const STATUS: Record<VerificationStatus, { label: string; card: string; badge: string; icon: React.ElementType }> = {
  VERIFIED: { label: 'Verified', card: 'border-emerald-200 bg-emerald-50', badge: 'bg-emerald-700', icon: ShieldCheck },
  MISMATCH: { label: 'Mismatch', card: 'border-amber-200 bg-amber-50', badge: 'bg-amber-700', icon: AlertTriangle },
  HALLUCINATED: { label: 'Likely fabricated', card: 'border-red-200 bg-red-50', badge: 'bg-red-700', icon: XCircle },
  NOT_FOUND: { label: 'Not found in Crossref', card: 'border-orange-200 bg-orange-50', badge: 'bg-orange-700', icon: SearchX },
  RETRACTED: { label: 'Retracted', card: 'border-rose-300 bg-rose-100', badge: 'bg-rose-900', icon: Ban },
  UNABLE_TO_VERIFY: { label: 'Could not check', card: 'border-slate-300 bg-slate-100', badge: 'bg-slate-600', icon: HelpCircle },
};
const ORDER = Object.keys(STATUS) as VerificationStatus[];
const CONCURRENCY = 3;

function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
// A leading =, +, - or @ would be run as a formula by spreadsheet programs.
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;

function toCsv(rs: VerificationResult[]) {
  const head = ['#', 'status', 'cited reference', 'registry title', 'doi', 'notes'];
  return [head, ...rs.map((r, i) => [i + 1, STATUS[r.status].label, r.citation.raw, r.metadata?.title, r.metadata?.doi, r.issues.join(' | ')])]
    .map((row) => row.map(csvCell).join(',')).join('\r\n');
}
function toMarkdown(rs: VerificationResult[]) {
  return ['# CiteGuard report', `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${rs.length} references`, '',
    ...rs.map((r, i) => [`## ${i + 1}. ${STATUS[r.status].label}`, `> ${r.citation.raw}`, ...r.issues.map((x) => `- ${x}`),
      r.metadata?.url ? `- Registry record: ${r.metadata.url}` : '', ''].filter(Boolean).join('\n'))].join('\n');
}

type Rate = { k: number; n: number; rate: number; ci95: number[] } | null;
const METRICS: [string, string, string][] = [
  ['real_verified', 'Real references verified', 'Real references from random Crossref works, in six citation styles, marked Verified.'],
  ['real_wrongly_called_missing', 'False alarms: real called missing', 'Real references reported as not found or fabricated (lower is better).'],
  ['corrupted_flagged', 'Corrupted references flagged', 'Real works with a changed year, first author, co-author or one title word that were not marked Verified.'],
  ['retracted_detected', 'Retracted works detected', 'Retracted papers marked Retracted.'],
  ['fabricated_flagged', 'Fabricated references flagged', 'References invented by an open language model that were not marked Verified.'],
  ['corrupted_flagged_by_baseline', 'Same corrupted set, naive baseline', 'Accepting any reference whose title matches Crossref\'s top hit would catch only this many.'],
];

export default function App() {
  const [text, setText] = useState(DEMO_PRESETS[0].text);
  const [results, setResults] = useState<VerificationResult[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [tab, setTab] = useState<'verify' | 'evaluation' | 'about'>('verify');
  const [filter, setFilter] = useState<VerificationStatus | 'ALL'>('ALL');
  const [format, setFormat] = useState<'apa7' | 'mla9' | 'bibtex'>('apa7');
  const [copied, setCopied] = useState('');
  const [message, setMessage] = useState('');
  const [dragging, setDragging] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [model, setModel] = useState(getSemanticModelStatus());
  const [modelPct, setModelPct] = useState(0);
  const [nli, setNli] = useState(getNliStatus());
  const [nliPct, setNliPct] = useState(0);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(OPENALEX_KEY_STORAGE) || '');
  const fileInput = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const loading = progress !== null;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  async function checkAll(list: ParsedCitation[], previous: VerificationResult[]) {
    const id = ++run.current;
    const out: VerificationResult[] = [...previous];
    let next = 0;
    let done = 0;
    setProgress({ done: 0, total: list.length });
    const worker = async () => {
      while (next < list.length && run.current === id) {
        const cit = list[next++];
        let res: VerificationResult;
        try {
          res = await verifySingleCitation(cit);
        } catch (err) {
          res = { citation: cit, status: 'UNABLE_TO_VERIFY', titleSimilarity: 0, claimAlignment: null, alignmentMethod: null,
            alignmentBasis: null, issues: [`Unexpected error: ${(err as Error).message}`], metadata: null, apa7: '', mla9: '', bibtex: '' };
        }
        if (run.current !== id) return;
        const at = out.findIndex((r) => r.citation.id === cit.id);
        if (at >= 0) out[at] = res; else out.push(res);
        out.sort((a, b) => a.citation.id.localeCompare(b.citation.id, undefined, { numeric: true }));
        setResults([...out]);
        setProgress({ done: ++done, total: list.length });
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (run.current === id) setProgress(null);
  }

  const detected = useMemo(() => {
    try {
      return extractCitations(/^\s*@\w+\s*\{/.test(text) ? bibtexToReferences(text) : text);
    } catch {
      return [];
    }
  }, [text]);

  function verify(source = text) {
    const input = /^\s*@\w+\s*\{/.test(source) ? bibtexToReferences(source) : source;
    const parsed = extractCitations(input);
    setFilter('ALL');
    if (!parsed.length) {
      setMessage('No references found. Add a "References" heading followed by one reference per entry, paste BibTeX, or try a demo.');
      return;
    }
    setMessage('');
    setResults([]);
    void checkAll(parsed, []);
  }

  function cancel() {
    run.current++;
    setProgress(null);
  }

  async function readFiles(files: FileList | File[]) {
    setMessage('Reading files…');
    const texts: string[] = [];
    const failed: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const r = await extractTextFromFile(file);
        if (!r.text.trim()) throw new Error('no extractable text (a scanned PDF?)');
        texts.push(r.text);
      } catch (err) {
        failed.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    if (texts.length) setText(texts.join('\n\n'));
    setMessage(failed.length ? `Could not read ${failed.join('; ')}` : '');
  }

  const counts = useMemo(() => Object.fromEntries(ORDER.map((s) => [s, results.filter((r) => r.status === s).length])) as Record<VerificationStatus, number>, [results]);
  const shown = filter === 'ALL' ? results : results.filter((r) => r.status === filter);
  const unchecked = results.filter((r) => r.status === 'UNABLE_TO_VERIFY');
  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50';
  const metrics = evaluation.metrics as unknown as Record<string, Rate>;

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <ShieldCheck aria-hidden className="h-9 w-9 text-indigo-800" />
            <div>
              <h1 className="font-serif text-xl font-bold">CiteGuard</h1>
              <p className="text-xs text-slate-600">Check every reference before you submit</p>
            </div>
          </div>
          <div role="tablist" aria-label="Sections" className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            {([['verify', 'Verify'], ['evaluation', 'Evaluation'], ['about', 'How it works']] as const).map(([id, label]) => (
              <button key={id} role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
                onKeyDown={(e) => {
                  const ids = ['verify', 'evaluation', 'about'] as const;
                  const i = ids.indexOf(id);
                  const n = e.key === 'ArrowRight' ? ids[(i + 1) % 3] : e.key === 'ArrowLeft' ? ids[(i + 2) % 3] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[2] : null;
                  if (n) { e.preventDefault(); setTab(n); setTimeout(() => document.getElementById(`tab-${n}`)?.focus(), 0); }
                }}
                className={`rounded-md px-3 py-1.5 ${tab === id ? 'bg-white text-indigo-800 shadow-sm' : 'text-slate-700'}`}>{label}</button>
            ))}
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {!online && (
          <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
            <WifiOff aria-hidden className="h-4 w-4" /> You are offline. Files can still be read, but references cannot be checked.
          </p>
        )}

        {tab === 'verify' && (
          <div role="tabpanel" id="panel-verify" aria-labelledby="tab-verify" className="grid gap-6 lg:grid-cols-12">
            <section aria-labelledby="in-h" className="min-w-0 lg:col-span-5">
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void readFiles(e.dataTransfer.files); }}
                className={`rounded-2xl border bg-white p-4 shadow-sm ${dragging ? 'border-indigo-600 ring-2 ring-indigo-200' : 'border-slate-200'}`}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="in-h" className="font-serif text-lg font-bold">Your references</h2>
                  <button className={btn} onClick={() => fileInput.current?.click()}><Upload aria-hidden className="h-3.5 w-3.5" />Add files</button>
                  <input ref={fileInput} type="file" multiple accept=".pdf,.docx,.txt,.md,.bib" className="hidden" aria-label="Add PDF, DOCX, BibTeX or text files"
                    onChange={(e) => { if (e.target.files) void readFiles(e.target.files); e.target.value = ''; }} />
                </div>
                <p className="mb-2 text-xs text-slate-600">Paste text, or drop one or more PDF, DOCX, BibTeX, TXT or MD files here.</p>
                <div className="mb-3 flex flex-wrap gap-2">
                  {DEMO_PRESETS.map((p) => (
                    <button key={p.id} className={`${btn} text-left`} title={p.subtitle} disabled={loading} onClick={() => { setText(p.text); verify(p.text); }}>
                      <Sparkles aria-hidden className="h-3.5 w-3.5" />{p.label}
                    </button>
                  ))}
                </div>
                <label htmlFor="refs" className="sr-only">Manuscript and reference list</label>
                <textarea id="refs" rows={13} value={text} onChange={(e) => setText(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs leading-relaxed focus:border-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
                {message && <p role="status" className="mt-2 text-sm font-medium text-red-700">{message}</p>}
                {loading ? (
                  <button onClick={cancel} className="mt-3 w-full rounded-xl border border-slate-400 bg-white py-3 text-sm font-bold">Stop</button>
                ) : (
                  <button onClick={() => verify()} disabled={!online || !text.trim()} className="mt-3 w-full rounded-xl bg-indigo-800 py-3 text-sm font-bold text-white hover:bg-indigo-900 disabled:opacity-50">Verify references</button>
                )}
                <p className="mt-3 flex gap-2 text-xs text-slate-600">
                  <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Files are read in this tab. For each reference only its title, first author and DOI are sent to Crossref and OpenAlex.
                </p>
                <details className="mt-3 text-xs text-slate-700" aria-label="References detected">
                  <summary className="cursor-pointer font-semibold">{detected.length} reference{detected.length === 1 ? '' : 's'} detected: what will be sent</summary>
                  {detected.length === 0 ? (
                    <p className="mt-1 text-slate-600">Nothing is sent yet. Add a "References" heading or paste a reference list.</p>
                  ) : (
                    <ol className="mt-1 max-h-48 list-decimal space-y-1 overflow-auto pl-5">
                      {detected.map((c) => (
                        <li key={c.id}><span className="font-medium">{c.firstAuthorLast || '?'}{c.year ? `, ${c.year}` : ''}</span>: {c.title.slice(0, 90)}{c.doi ? ` · ${c.doi}` : ''}</li>
                      ))}
                    </ol>
                  )}
                  <p className="mt-1 text-slate-600">Only these title, first-author and DOI values leave your browser. Check the count against your document.</p>
                </details>
                <details className="mt-3 text-xs text-slate-700">
                  <summary className="cursor-pointer font-semibold">Optional settings</summary>
                  <label className="mt-2 block" htmlFor="oa">OpenAlex API key (free). Without it, OpenAlex title search has a small daily limit. Stored only in this browser.</label>
                  <input id="oa" type="password" autoComplete="off" value={apiKey} className="mt-1 w-full rounded-lg border border-slate-300 p-2"
                    onChange={(e) => { setApiKey(e.target.value); localStorage.setItem(OPENALEX_KEY_STORAGE, e.target.value); }} />
                  <button className={`${btn} mt-2`} disabled={model === 'loading' || model === 'ready'}
                    onClick={async () => { setModel('loading'); setModel((await preloadLocalModel(setModelPct)) ? 'ready' : 'fallback'); }}>
                    <Cpu aria-hidden className="h-3.5 w-3.5" />
                    {model === 'ready' ? 'Local topic model active' : model === 'loading' ? `Loading model ${modelPct}%` : model === 'fallback' ? 'Model unavailable, using word overlap' : 'Load local topic model (~23 MB)'}
                  </button>
                  <button className={`${btn} mt-2 ml-2`} disabled={nli === 'loading' || nli === 'ready'}
                    onClick={async () => { setNli('loading'); setNli((await preloadNliModel(setNliPct)) ? 'ready' : 'failed'); }}>
                    <Cpu aria-hidden className="h-3.5 w-3.5" />
                    {nli === 'ready' ? 'Claim-check model active' : nli === 'loading' ? `Loading model ${nliPct}%` : nli === 'failed' ? 'Claim-check model unavailable' : 'Load claim-check model (~90 MB)'}
                  </button>
                  <p className="mt-1 text-slate-600">Both models run in this tab. After loading, verify again to include the claim check.</p>
                </details>
              </div>
            </section>

            <section aria-labelledby="out-h" className="min-w-0 lg:col-span-7">
              <h2 id="out-h" className="sr-only">Report</h2>
              <p aria-live="polite" className="sr-only">{loading ? `Checked ${progress.done} of ${progress.total}` : results.length ? `Finished: ${results.length} references checked` : ''}</p>
              {loading && (
                <div className="mb-3">
                  <div className="mb-1 flex items-center gap-2 text-sm"><Loader2 aria-hidden className="h-4 w-4 animate-spin" />Checking {progress.done} of {progress.total}</div>
                  <progress className="h-2 w-full" max={progress.total} value={progress.done} />
                </div>
              )}
              {!results.length && !loading && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <h3 className="font-serif text-lg font-bold">No report yet</h3>
                  <p className="mt-1 text-sm text-slate-600">Verify your list, or run a demo to see fabricated, mismatched and retracted references side by side.</p>
                </div>
              )}
              {results.length > 0 && (
                <>
                  <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter by result">
                    {(['ALL', ...ORDER] as const).filter((s) => s === 'ALL' || counts[s] > 0).map((s) => (
                      <button key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === s ? 'border-indigo-800 bg-indigo-800 text-white' : 'border-slate-300 bg-white'}`}>
                        {s === 'ALL' ? `All ${results.length}` : `${STATUS[s].label} ${counts[s]}`}
                      </button>
                    ))}
                  </div>
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2">
                    <span className="flex items-center gap-1 px-1 text-xs font-semibold text-slate-600"><Download aria-hidden className="h-3.5 w-3.5" />Report</span>
                    <button className={btn} disabled={loading} onClick={() => download('citeguard-report.csv', 'text/csv;charset=utf-8', toCsv(results))}>CSV</button>
                    <button className={btn} disabled={loading} onClick={() => download('citeguard-report.md', 'text/markdown', toMarkdown(results))}>Markdown</button>
                    <button className={btn} disabled={loading} onClick={() => download('citeguard-report.json', 'application/json', JSON.stringify(results, null, 1))}>JSON</button>
                    <button className={btn} disabled={loading} onClick={() => download('citeguard-verified.bib', 'text/plain', results.filter((r) => r.status === 'VERIFIED').map((r) => r.bibtex).join('\n\n'))}>Verified .bib</button>
                    <button className={btn} disabled={loading} onClick={() => window.print()}>Print / PDF</button>
                    {unchecked.length > 0 && !loading && (
                      <button className={btn} onClick={() => void checkAll(unchecked.map((r) => r.citation), results)}>Retry {unchecked.length} unchecked</button>
                    )}
                    <label className="ml-auto flex items-center gap-1 text-xs">Style
                      <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className="rounded border border-slate-300 p-1">
                        <option value="apa7">APA 7</option><option value="mla9">MLA 9</option><option value="bibtex">BibTeX</option>
                      </select>
                    </label>
                  </div>
                  <ul className="flex flex-col gap-3">
                    {shown.map((r) => {
                      const meta = STATUS[r.status];
                      const Icon = meta.icon;
                      return (
                        <li key={r.citation.id} className={`break-inside-avoid rounded-2xl border p-4 ${meta.card}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${meta.badge}`}><Icon aria-hidden className="h-3.5 w-3.5" />{meta.label}</span>
                            {r.metadata?.url && (
                              <a href={r.metadata.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-800 underline">Registry record<ExternalLink aria-hidden className="h-3 w-3" /></a>
                            )}
                          </div>
                          <p className="mt-2 break-words text-sm text-slate-900">{r.citation.raw}</p>
                          {r.issues.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs font-medium">{r.issues.map((x) => <li key={x} className="break-words">{x}</li>)}</ul>}
                          {r.claimAlignment !== null && r.citation.claimSentence && (
                            <p className="mt-2 rounded-lg bg-white/80 p-2 text-xs">
                              <strong>Topic match ({r.alignmentMethod === 'onnx-minilm' ? 'embedding' : 'word overlap'}, {r.claimAlignment}%):</strong> “{r.citation.claimSentence}”
                              <span className="block text-slate-600">Compares topics with the {r.alignmentBasis === 'abstract' ? 'abstract' : 'title'}. {r.claimNli ? '' : 'Load the claim-check model in Optional settings to test whether the abstract contradicts your sentence.'}</span>
                            </p>
                          )}
                          {r.claimNli && (
                            <p className={`mt-2 rounded-lg p-2 text-xs font-medium ${isContradiction(r.claimNli) ? 'border border-red-300 bg-red-50 text-red-900' : 'bg-white/80 text-slate-700'}`}>
                              {isContradiction(r.claimNli)
                                ? 'Claim check: a sentence of the abstract may contradict yours. The check is imperfect and can raise false alarms, so read the source before deciding.'
                                : 'Claim check: no sentence of the abstract contradicts yours. This does not prove the source supports it.'}
                            </p>
                          )}
                          {r[format] && r.status !== 'RETRACTED' && (
                            <details className="mt-2 text-xs">
                              <summary className="cursor-pointer font-semibold">Registry citation</summary>
                              <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-2 text-slate-100">{r[format]}</pre>
                              <button className={`${btn} mt-1`} onClick={() => { void navigator.clipboard.writeText(r[format]); setCopied(r.citation.id); setTimeout(() => setCopied(''), 1500); }}>
                                {copied === r.citation.id ? <Check aria-hidden className="h-3 w-3" /> : <Copy aria-hidden className="h-3 w-3" />}{copied === r.citation.id ? 'Copied' : 'Copy'}
                              </button>
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          </div>
        )}

        {tab === 'evaluation' && (
          <section role="tabpanel" id="panel-evaluation" aria-labelledby="tab-evaluation" className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-serif text-2xl font-bold">Held-out test results</h2>
            <p className="mt-1 text-sm text-slate-600">
              {evaluation.metrics.items} references in six citation styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago), drawn at random from Crossref and held out while the checks were developed (the test half was run twice; fixes in between were prompted by first-run failures, so treat the figures as optimistic; see the README history), through the same code as this page on {evaluation.date.slice(0, 10)}. Brackets show 95% Wilson confidence intervals.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {METRICS.map(([key, label, what]) => {
                const m = metrics[key];
                return m ? (
                  <div key={key} className="rounded-xl border border-slate-200 p-4">
                    <div className="text-sm font-semibold">{label}</div>
                    <div className="mt-1 font-serif text-3xl font-bold text-indigo-900">{m.rate}%</div>
                    <div className="text-xs text-slate-600">{m.k} of {m.n} · CI {m.ci95[0]}–{m.ci95[1]}%</div>
                    <p className="mt-2 text-xs text-slate-600">{what}</p>
                  </div>
                ) : null;
              })}
            </div>
            <p className="mt-3 text-sm text-slate-700">
              One of the 100 "fabricated" references is a real book the model recalled correctly (Bishop, <em>Pattern Recognition and Machine Learning</em>); the tool correctly verified it and it is counted as a miss here. Two earlier real papers of this kind were removed as label errors before the final run (see the README). Corrupted references where only one co-author was changed are the weakest case.</p>
            <h3 className="mt-6 font-serif text-lg font-bold">Claim check (optional model)</h3>
            <p className="mt-1 text-sm text-slate-600">120 held-out pairs of a claim sentence and a paper. The check flags a sentence when a sentence of the abstract contradicts it. Thresholds were chosen on separate development pairs.</p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              <li>Opposite finding flagged: {claimEval.test.contradiction.flagged} of {claimEval.test.contradiction.n}</li>
              <li>False alarm on a correct sentence: {claimEval.test.support.flagged} of {claimEval.test.support.n}</li>
              <li>Sentence matched with a paper from the wrong source flagged: {claimEval.test.wrong_source.flagged} of {claimEval.test.wrong_source.n}</li>
            </ul>
            <p className="mt-2 text-sm font-medium text-slate-800">The check is imperfect: it can flag a correct sentence, for example when the abstract also describes other work. It never changes a reference's status and cannot prove support. Read the source.</p>
            <p className="mt-4 text-sm text-slate-600">Dataset, scripts and per-reference outcomes are in the <code>eval/</code> folder of the repository.</p>
          </section>
        )}

        {tab === 'about' && (
          <section role="tabpanel" id="panel-about" aria-labelledby="tab-about" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
            <h2 className="font-serif text-2xl font-bold text-slate-900">How it works, and where it stops</h2>
            <p>Each reference is looked up by DOI, or by title, in Crossref and OpenAlex. The record found is compared with what you cited: title, first author, year and retraction flags.</p>
            <p><strong>Likely fabricated</strong> means both registries were searched and neither has it. <strong>Not found in Crossref</strong> means OpenAlex could not be searched, so preprints and books were not covered. Neither is proof: check by hand.</p>
            <p>Books, reports, theses and very new papers are often missing from these registries. The topic match shows whether the cited work is about the same subject as your sentence, nothing more.</p>
            <p>No paid or hosted language model is used. Two optional small models (all-MiniLM-L6-v2 for topic match, nli-deberta-v3-xsmall for the claim check) are downloaded to your browser once and run there; they never change a verdict.</p>
          </section>
        )}
      </main>
    </div>
  );
}
