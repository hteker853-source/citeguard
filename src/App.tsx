import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Ban, Check, Copy, Cpu, Download, ExternalLink, FileText, HelpCircle, Loader2, Lock, Moon, Search, SearchX,
  ShieldCheck, Sparkles, Sun, Upload, Wand2, WifiOff, XCircle, Zap, FileSearch, BadgeCheck,
} from 'lucide-react';
import { DEMO_PRESETS } from './engine/presets';
import { bibtexToReferences, extractCitations, ParsedCitation } from './engine/citationParser';
import { CONTACT_STORAGE, OPENALEX_KEY_STORAGE, verifySingleCitation, VerificationResult, VerificationStatus } from './engine/verifier';
import { extractTextFromFile } from './engine/fileParser';
import { preloadLocalModel, getSemanticModelStatus, preloadNliModel, getNliStatus } from './engine/semanticScorer';
import { isContradiction } from './engine/verifier';
import evaluation from '../eval/results_styles_test.json';
import claimEval from '../eval/results_nli.json';
import { metrics as c2018 } from '../eval/results_fresh_crossref_2018_2021_v97.json';
import { metrics as c2014 } from '../eval/results_fresh_crossref_2014_2017_v97.json';
import { metrics as c2010 } from '../eval/results_fresh_crossref_2010_2013_v97.json';

const COHORTS = [['2018–2021', c2018], ['2014–2017', c2014], ['2010–2013', c2010]] as const;

const STATUS: Record<VerificationStatus, { label: string; short: string; icon: React.ElementType }> = {
  VERIFIED: { label: 'Verified', short: 'Found and matches', icon: ShieldCheck },
  NOT_FOUND: { label: 'Unverified (not in registries)', short: 'Not found in open registries', icon: SearchX },
  MISMATCH: { label: 'Conflicting metadata', short: 'Found, title/author/year differs', icon: AlertTriangle },
  HALLUCINATED: { label: 'Likely fabricated', short: 'Strong conflict: fake or mismatched DOI', icon: XCircle },
  RETRACTED: { label: 'Retracted', short: 'Officially retracted', icon: Ban },
  UNABLE_TO_VERIFY: { label: 'Could not verify (service limit)', short: 'Rate limit / timeout — retry', icon: HelpCircle },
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

/** The parser joins wrapped lines, so match the words with any whitespace between them. */
const findInText = (text: string, raw: string) => text.match(new RegExp(raw.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')))?.[0];
const statusText = (r: VerificationResult) => r.doiOnlyVerified ? 'Verified (DOI only — title not comparable)' : STATUS[r.status].label;

function toCsv(rs: VerificationResult[]) {
  const head = ['#', 'status', 'cited reference', 'registry title', 'doi', 'notes'];
  return [head, ...rs.map((r, i) => [i + 1, statusText(r), r.citation.raw, r.metadata?.title, r.metadata?.doi, r.issues.join(' | ')])]
    .map((row) => row.map(csvCell).join(',')).join('\r\n');
}
function toMarkdown(rs: VerificationResult[]) {
  return ['# CiteGuard report', `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${rs.length} references`, '',
    ...rs.map((r, i) => [`## ${i + 1}. ${statusText(r)}`, `> ${r.citation.raw}`, ...r.issues.map((x) => `- ${x}`),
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


const FIX_RANK: Record<VerificationStatus, number> = { RETRACTED: 0, HALLUCINATED: 1, NOT_FOUND: 2, MISMATCH: 3, UNABLE_TO_VERIFY: 4, VERIFIED: 5 };
const doiUrl = (d: string) => `https://doi.org/${d}`;

function Ring({ pct }: { pct: number }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" role="img" aria-label={`${pct}% of references verified`}>
      <circle cx="44" cy="44" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="9" />
      <circle cx="44" cy="44" r={r} fill="none" stroke="var(--ok)" strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform="rotate(-90 44 44)" style={{ transition: 'stroke-dashoffset .6s ease' }} />
      <text x="44" y="49" textAnchor="middle" fontSize="19" fontWeight="800" fill="var(--text)">{pct}%</text>
    </svg>
  );
}

export default function App() {
  const [text, setText] = useState('');
  const [results, setResults] = useState<VerificationResult[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; started: number } | null>(null);
  const [tab, setTab] = useState<'verify' | 'evaluation' | 'about'>('verify');
  const [filter, setFilter] = useState<VerificationStatus | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'order' | 'severity'>('severity');
  const [format, setFormat] = useState<'apa7' | 'mla9' | 'bibtex'>('apa7');
  const [copied, setCopied] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'ok' | 'bad'>('bad');
  const [pendingFix, setPendingFix] = useState<string | null>(null);
  const [undoMap, setUndoMap] = useState<Record<string, { before: string; after: string }>>({});
  const [dragging, setDragging] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [model, setModel] = useState(getSemanticModelStatus());
  const [modelPct, setModelPct] = useState(0);
  const [nli, setNli] = useState(getNliStatus());
  const [nliPct, setNliPct] = useState(0);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(OPENALEX_KEY_STORAGE) || '');
  const [contact, setContact] = useState(() => localStorage.getItem(CONTACT_STORAGE) || '');
  const fileInput = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const loading = progress !== null;
  const started = results.length > 0 || loading;
  // The example buttons disappear when a run starts, so move focus to the report instead of losing it.
  const reportHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (started && (document.activeElement === document.body || !document.activeElement)) reportHeading.current?.focus(); }, [started]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('citeguard_theme', next ? 'dark' : 'light'); } catch {}
  }

  async function checkAll(list: ParsedCitation[], previous: VerificationResult[]) {
    const id = ++run.current;
    const out: VerificationResult[] = [...previous];
    let next = 0;
    let done = 0;
    const t0 = Date.now();
    setProgress({ done: 0, total: list.length, started: t0 });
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
        setProgress({ done: ++done, total: list.length, started: t0 });
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (run.current === id) setProgress(null);
  }

  const detected = useMemo(() => {
    try { return extractCitations(/^\s*@\w+\s*\{/.test(text) ? bibtexToReferences(text) : text); } catch { return []; }
  }, [text]);

  function verify(source = text) {
    const input = /^\s*@\w+\s*\{/.test(source) ? bibtexToReferences(source) : source;
    const parsed = extractCitations(input);
    setFilter('ALL'); setQuery(''); setPendingFix(null); setUndoMap({});
    if (!parsed.length) {
      setMessageTone('bad');
      setMessage('No references found. Add a "References" heading followed by one reference per entry, paste BibTeX, or try an example.');
      return;
    }
    setMessage('');
    setResults([]);
    void checkAll(parsed, []);
  }
  function cancel() { run.current++; setProgress(null); }
  function reset() { run.current++; setProgress(null); setResults([]); setFilter('ALL'); setQuery(''); setPendingFix(null); setUndoMap({}); setMessage(''); }

  async function readFiles(files: FileList | File[]) {
    setMessage('Reading files…');
    const texts: string[] = [];
    const failed: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const r = await extractTextFromFile(file);
        if (!r.text.trim()) throw new Error('no extractable text (a scanned PDF?)');
        texts.push(r.text);
      } catch (err) { failed.push(`${file.name}: ${(err as Error).message}`); }
    }
    if (texts.length) {
      setText(texts.join('\n\n'));
      setResults([]);
      setPendingFix(null);
      setUndoMap({});
    }
    setMessageTone('bad');
    setMessage(failed.length ? `Could not read ${failed.join('; ')}` : '');
  }
  function requestFix(r: VerificationResult) {
    setPendingFix(r.citation.id);
  }
  function confirmFix(r: VerificationResult) {
    const fixed = r[format];
    if (!fixed) return;
    const after = fixed.replace(/\n/g, ' ');
    const before = r.citation.raw;
    const found = findInText(text, before);
    if (found) {
      setText(text.replace(found, () => after));
      setUndoMap((prev) => ({ ...prev, [r.citation.id]: { before: found, after } }));
      setMessageTone('ok');
      setMessage('Replaced citation in your text. You can undo this change at any time.');
    } else {
      setMessageTone('bad');
      setMessage('Could not apply replacement: original citation text was already modified.');
    }
    setPendingFix(null);
    setCopied('fix-' + r.citation.id);
    setTimeout(() => setCopied(''), 2200);
  }
  function undoFix(id: string) {
    setTimeout(() => document.getElementById(`use-${id}`)?.focus(), 0);
    const entry = undoMap[id];
    if (!entry) return;
    if (!text.includes(entry.after)) {
      setMessageTone('bad');
      setMessage('Could not undo: that citation was edited manually after replacement.');
      setUndoMap((prev) => { const next = { ...prev }; delete next[id]; return next; });
      return;
    }
    setText(text.replace(entry.after, () => entry.before));
    setUndoMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setMessageTone('ok');
    setMessage('Reverted citation back to your original text.');
  }

  const counts = useMemo(() => Object.fromEntries(ORDER.map((s) => [s, results.filter((r) => r.status === s).length])) as Record<VerificationStatus, number>, [results]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = results.filter((r) => (filter === 'ALL' || r.status === filter) &&
      (!q || r.citation.raw.toLowerCase().includes(q) || (r.metadata?.title || '').toLowerCase().includes(q) || (r.metadata?.doi || '').toLowerCase().includes(q)));
    if (sort === 'severity') list = [...list].sort((a, b) => FIX_RANK[a.status] - FIX_RANK[b.status]);
    return list;
  }, [results, filter, query, sort]);
  const unchecked = results.filter((r) => r.status === 'UNABLE_TO_VERIFY');
  const checked = results.length - unchecked.length;
  const pct = checked ? Math.round((counts.VERIFIED / checked) * 100) : 0;
  const attention = counts.HALLUCINATED + counts.NOT_FOUND + counts.RETRACTED + counts.MISMATCH;
  const eta = progress && progress.done > 0 ? Math.max(1, Math.round(((Date.now() - progress.started) / progress.done) * (progress.total - progress.done) / 1000)) : null;
  const metrics = evaluation.metrics as unknown as Record<string, Rate>;
  const fixable = results.filter((r) => r.metadata && r[format] && (r.status === 'MISMATCH' || r.status === 'VERIFIED'));

  const inputCard = (
    <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void readFiles(e.dataTransfer.files); }}
      className={`card p-4 sm:p-5 ${dragging ? 'ring-2 ring-[color:var(--ring)]' : ''}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="in-h" className="text-base font-bold">Your manuscript or reference list</h2>
        <button className="btn" onClick={() => fileInput.current?.click()}><Upload aria-hidden className="h-4 w-4" />Upload file</button>
        <input ref={fileInput} type="file" multiple accept=".pdf,.docx,.txt,.md,.bib" className="hidden" aria-label="Add PDF, DOCX, BibTeX or text files"
          onChange={(e) => { if (e.target.files) void readFiles(e.target.files); e.target.value = ''; }} />
      </div>
      <label htmlFor="refs" className="sr-only">Manuscript and reference list</label>
      <textarea id="refs" rows={started ? 9 : 10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Paste your references here (or the whole manuscript with a "References" heading).\nPDF, DOCX, BibTeX, TXT and MD files can be dropped on this box.'}
        className="field font-mono text-xs leading-relaxed" />
      {message && <p role="status" className={`mt-2 text-sm font-semibold ${messageTone === 'ok' ? 'text-[color:var(--ok)]' : 'text-[color:var(--bad)]'}`}>{message}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {loading ? (
          <button onClick={cancel} className="btn btn-lg flex-1">Stop</button>
        ) : (
          <button onClick={() => verify()} disabled={!online || !text.trim()} className="btn btn-primary btn-lg flex-1"><Zap aria-hidden className="h-4 w-4" />Verify references</button>
        )}
        <span className="text-xs text-[color:var(--muted)]" aria-live="polite">{detected.length} detected</span>
      </div>
      <p className="mt-3 flex gap-2 text-xs text-[color:var(--muted)]">
        <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Files are read in this tab. Only each reference's title, first author and DOI go to Crossref, DataCite, OpenAlex and Europe PMC.
      </p>
      <details className="mt-3 text-xs text-[color:var(--muted)]">
        <summary className="cursor-pointer font-semibold text-[color:var(--text)]">What will be sent ({detected.length} reference{detected.length === 1 ? '' : 's'})</summary>
        {detected.length === 0 ? <p className="mt-1">Nothing yet. Add a "References" heading or paste a list.</p> : (
          <ol className="mt-1 max-h-48 list-decimal space-y-1 overflow-auto pl-5">
            {detected.map((c) => <li key={c.id}><span className="font-medium text-[color:var(--text)]">{c.firstAuthorLast || '?'}{c.year ? `, ${c.year}` : ''}</span>: {c.title.slice(0, 90)}{c.doi ? ` · ${c.doi}` : ''}</li>)}
          </ol>
        )}
        <p className="mt-1">Check the count against your document.</p>
      </details>
      <details className="mt-3 text-xs text-[color:var(--muted)]">
        <summary className="cursor-pointer font-semibold text-[color:var(--text)]">Settings</summary>
        <label className="mt-2 block" htmlFor="ct">Contact e-mail for the registries' "polite pool" (optional, faster and more reliable). Sent as <code>mailto</code> to Crossref and OpenAlex; stored only in this browser.</label>
        <input id="ct" type="email" autoComplete="off" value={contact} className="field mt-1" placeholder="you@example.org"
          onChange={(e) => { setContact(e.target.value); localStorage.setItem(CONTACT_STORAGE, e.target.value); }} />
        <label className="mt-3 block" htmlFor="oa">OpenAlex API key (free). Without it OpenAlex title search has a small daily limit.</label>
        <input id="oa" type="password" autoComplete="off" value={apiKey} className="field mt-1"
          onChange={(e) => { setApiKey(e.target.value); localStorage.setItem(OPENALEX_KEY_STORAGE, e.target.value); }} />
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn" disabled={model === 'loading' || model === 'ready'}
            onClick={async () => { setModel('loading'); setModel((await preloadLocalModel(setModelPct)) ? 'ready' : 'fallback'); }}>
            <Cpu aria-hidden className="h-4 w-4" />{model === 'ready' ? 'Topic model active' : model === 'loading' ? `Loading ${modelPct}%` : model === 'fallback' ? 'Unavailable, using word overlap' : 'Load topic model (~23 MB)'}
          </button>
          <button className="btn" disabled={nli === 'loading' || nli === 'ready'}
            onClick={async () => { setNli('loading'); setNli((await preloadNliModel(setNliPct)) ? 'ready' : 'failed'); }}>
            <Cpu aria-hidden className="h-4 w-4" />{nli === 'ready' ? 'Claim-check model active' : nli === 'loading' ? `Loading ${nliPct}%` : nli === 'failed' ? 'Claim check unavailable' : 'Load claim-check model (~90 MB)'}
          </button>
        </div>
        <p className="mt-1">Both models run in this tab. After loading, verify again to include the claim check.</p>
      </details>
    </div>
  );

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded focus:bg-[color:var(--surface)] focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-20 border-b border-[color:var(--border)] bg-[color:var(--surface)]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <button onClick={() => setTab('verify')} className="flex items-center gap-2.5 rounded-lg text-left" aria-label="CiteGuard home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[color:var(--brand)] text-[color:var(--brand-ink)]"><ShieldCheck aria-hidden className="h-5 w-5" /></span>
            <span className="text-lg font-extrabold tracking-tight">CiteGuard</span>
          </button>
          <div className="flex items-center gap-2">
            <div role="tablist" aria-label="Sections" className="flex gap-1 rounded-xl bg-[color:var(--surface-2)] p-1 text-sm font-semibold">
              {([['verify', 'Verify'], ['evaluation', 'Evidence'], ['about', 'How it works']] as const).map(([id, label]) => (
                <button key={id} role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
                  onKeyDown={(e) => {
                    const ids = ['verify', 'evaluation', 'about'] as const;
                    const i = ids.indexOf(id);
                    const n = e.key === 'ArrowRight' ? ids[(i + 1) % 3] : e.key === 'ArrowLeft' ? ids[(i + 2) % 3] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[2] : null;
                    if (n) { e.preventDefault(); setTab(n); setTimeout(() => document.getElementById(`tab-${n}`)?.focus(), 0); }
                  }}
                  className={`min-h-9 rounded-lg px-3 ${tab === id ? 'bg-[color:var(--surface)] text-[color:var(--brand)] shadow-sm' : 'text-[color:var(--muted)]'}`}>{label}</button>
              ))}
            </div>
            <button className="btn !min-h-10 !px-2.5" onClick={toggleTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title="Theme">
              {dark ? <Sun aria-hidden className="h-4 w-4" /> : <Moon aria-hidden className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {!online && (
          <p role="alert" className="mb-4 flex items-center gap-2 rounded-xl border border-[color:var(--warn-bd)] bg-[color:var(--warn-bg)] p-3 text-sm text-[color:var(--warn)]">
            <WifiOff aria-hidden className="h-4 w-4" /> You are offline. Files can still be read, but references cannot be checked.
          </p>
        )}

        {tab === 'verify' && (
          <div role="tabpanel" id="panel-verify" aria-labelledby="tab-verify">
            {!started && (
              <section className="rise mb-8 text-center" aria-labelledby="hero-h">
                <p className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-1 text-xs font-semibold text-[color:var(--muted)]"><Lock aria-hidden className="h-3.5 w-3.5" />Runs in your browser · no account · no uploads of your files</p>
                <h1 id="hero-h" className="mx-auto max-w-3xl text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">Catch fabricated references <span className="text-[color:var(--brand)]">before a reviewer does</span></h1>
                <p className="mx-auto mt-4 max-w-2xl text-base text-[color:var(--muted)] sm:text-lg">AI tools invent citations that look real. CiteGuard checks every reference against Crossref, DataCite, OpenAlex and Europe PMC and tells you what is verified, what differs, what is retracted, and what could not be verified.</p>
                <div className="mx-auto mt-6 grid max-w-3xl gap-3 text-left sm:grid-cols-3">
                  {[[FileSearch, 'Real records only', 'Each reference is looked up by DOI or title in public scholarly registries.'], [BadgeCheck, 'Honest verdicts', 'Not found never means proven fake. The tool says what it could not search.'], [Wand2, 'One-click fixes', 'Replace a mismatched reference with the registry version, then export a clean list.']].map(([I, t, d]) => {
                    const Ico = I as React.ElementType;
                    return <div key={t as string} className="card p-4"><Ico aria-hidden className="mb-2 h-5 w-5 text-[color:var(--brand)]" /><h2 className="text-sm font-bold">{t as string}</h2><p className="mt-1 text-xs text-[color:var(--muted)]">{d as string}</p></div>;
                  })}
                </div>
                <h2 className="mt-8 text-sm font-bold uppercase tracking-wide text-[color:var(--muted)]">Try an example in one click</h2>
                <div className="mx-auto mt-3 grid max-w-4xl gap-3 sm:grid-cols-3">
                  {DEMO_PRESETS.map((p) => (
                    <button key={p.id} className="card group p-4 text-left transition hover:-translate-y-0.5" disabled={loading} onClick={() => { setText(p.text); verify(p.text); }}>
                      <span className="flex items-center gap-1.5 text-sm font-bold"><Sparkles aria-hidden className="h-4 w-4 text-[color:var(--brand)]" />{p.label}</span>
                      <span className="mt-1 block text-xs text-[color:var(--muted)]">{p.subtitle}</span>
                      <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[color:var(--brand)]">Run this example →</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className={started ? 'grid gap-6 lg:grid-cols-12' : 'mx-auto max-w-3xl'}>

              {started && (
                <section aria-labelledby="out-h" className="min-w-0 lg:col-span-8">
                  <h1 id="out-h" ref={reportHeading} tabIndex={-1} className="sr-only">Verification Report</h1>
                  <p aria-live="polite" className="sr-only">{loading ? `Checked ${progress.done} of ${progress.total}` : `Finished: ${results.length} references checked`}</p>

                  {loading && (
                    <div className="card rise mb-4 p-4">
                      <div className="mb-2 flex items-center justify-between text-sm font-semibold">
                        <span className="flex items-center gap-2"><Loader2 aria-hidden className="h-4 w-4 animate-spin" />Checking {progress.done} of {progress.total}</span>
                        <span className="flex items-center gap-3 text-xs font-medium text-[color:var(--muted)]">{eta ? `about ${eta}s left` : 'starting…'}<button onClick={cancel} className="btn">Stop</button></span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-[color:var(--surface-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label="Verification progress">
                        <div className="h-full rounded-full bg-[color:var(--brand)] transition-all duration-500" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                      </div>
                    </div>
                  )}

                  {results.length > 0 && (
                    <div className="rise mb-4 grid gap-3 sm:grid-cols-[auto_1fr]">
                      <div className="card flex items-center gap-4 p-4">
                        <Ring pct={pct} />
                        <div>
                          <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--muted)]">Reference health</div>
                          <div className="text-lg font-extrabold">{counts.VERIFIED} verified · {attention} flagged{counts.UNABLE_TO_VERIFY ? ` · ${counts.UNABLE_TO_VERIFY} unchecked` : ''}</div>
                          <div className="text-xs text-[color:var(--muted)]">of {results.length} references</div>
                          {unchecked.length > 0 && !loading && <button className="btn btn-primary mt-2" onClick={() => void checkAll(unchecked.map((r) => r.citation), results)}>Retry {unchecked.length} unchecked</button>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {ORDER.filter((s) => counts[s] > 0).map((s) => {
                          const I = STATUS[s].icon;
                          return (
                            <button key={s} aria-pressed={filter === s} onClick={() => setFilter(filter === s ? 'ALL' : s)}
                              className={`card relative overflow-hidden p-3 text-left transition hover:-translate-y-0.5 ${filter === s ? 'ring-2 ring-[color:var(--ring)]' : ''}`}>
                              <span className={`absolute inset-y-0 left-0 w-1.5 bar-${s}`} aria-hidden />
                              <span className="flex items-center gap-1.5 pl-1.5 text-xs font-semibold text-[color:var(--muted)]"><I aria-hidden className="h-3.5 w-3.5" />{STATUS[s].label}</span>
                              <span className="block pl-1.5 text-2xl font-extrabold">{counts[s]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {results.length > 0 && (
                    <div className="no-print mb-4 flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[12rem] flex-1">
                        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--muted)]" />
                        <label htmlFor="q" className="sr-only">Search the report</label>
                        <input id="q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, author, DOI" className="field !pl-9" />
                      </div>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--muted)]">Sort
                        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="field !w-auto !py-2">
                          <option value="severity">Needs attention first</option><option value="order">Order in document</option>
                        </select>
                      </label>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-[color:var(--muted)]">Style
                        <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className="field !w-auto !py-2">
                          <option value="apa7">APA 7</option><option value="mla9">MLA 9</option><option value="bibtex">BibTeX</option>
                        </select>
                      </label>
                    </div>
                  )}

                  {results.length > 0 && (
                    <div className="no-print card mb-4 flex flex-wrap items-center gap-2 p-2.5">
                      <span className="flex items-center gap-1 px-1 text-xs font-bold text-[color:var(--muted)]"><Download aria-hidden className="h-3.5 w-3.5" />Export</span>
                      <button className="btn" disabled={loading} onClick={() => download('citeguard-report.csv', 'text/csv;charset=utf-8', toCsv(results))}>CSV</button>
                      <button className="btn" disabled={loading} onClick={() => download('citeguard-report.md', 'text/markdown', toMarkdown(results))}>Markdown</button>
                      <button className="btn" disabled={loading} onClick={() => download('citeguard-report.json', 'application/json', JSON.stringify(results, null, 1))}>JSON</button>
                      <button className="btn" disabled={loading} onClick={() => download('citeguard-verified.bib', 'text/plain', results.filter((r) => r.status === 'VERIFIED').map((r) => r.bibtex).join('\n\n'))}>Verified .bib</button>
                      <button className="btn" disabled={loading} onClick={() => window.print()}>Print / PDF</button>
                      <button className="btn" disabled={loading || !fixable.length} onClick={() => { void navigator.clipboard.writeText(fixable.map((r) => r[format]).join('\n\n')); setCopied('all'); setTimeout(() => setCopied(''), 1800); }}>
                        {copied === 'all' ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}{copied === 'all' ? 'Copied' : `Copy ${fixable.length} clean references`}
                      </button>
                    </div>
                  )}

                  <ul className="flex flex-col gap-3">
                    {shown.map((r, i) => {
                      const meta = STATUS[r.status];
                      const Icon = meta.icon;
                      const m = r.metadata;
                      return (
                        <li key={r.citation.id} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }} className="card rise relative break-inside-avoid overflow-hidden p-4 pl-5">
                          <span className={`absolute inset-y-0 left-0 w-1.5 bar-${r.status}`} aria-hidden />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="flex items-center gap-2 text-base font-normal">
                              <span className="text-xs font-bold text-[color:var(--muted)]">#{r.citation.id.replace(/\D/g, '') || i + 1}</span>
                              <span className={`badge s-${r.status}`}><Icon aria-hidden className="h-3.5 w-3.5" />{r.doiOnlyVerified ? 'Verified (DOI only — title not comparable)' : meta.label}</span>
                              <span className="hidden text-xs text-[color:var(--muted)] sm:inline">{r.doiOnlyVerified ? 'DOI resolved; author and year agree' : meta.short}</span>
                            </h2>
                            <span className="no-print flex flex-wrap items-center gap-3 text-xs font-semibold">
                              {m?.doi && <a href={doiUrl(m.doi)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[color:var(--brand)] underline">DOI<ExternalLink aria-hidden className="h-3 w-3" /></a>}
                              {m?.url && /^https?:\/\//i.test(m.url) && <a href={m.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[color:var(--brand)] underline">Registry record<ExternalLink aria-hidden className="h-3 w-3" /></a>}
                            </span>
                          </div>
                          <div className={m ? 'mt-2.5 grid gap-2 sm:grid-cols-2' : 'mt-2.5'}>
                            <div className="min-w-0 [overflow-wrap:anywhere] rounded-xl border border-[color:var(--border)] p-3 text-sm">
                              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-[color:var(--muted)]">You cited</span>
                              <p className="break-words">{r.citation.raw}</p>
                            </div>
                            {m && (
                              <div className="min-w-0 [overflow-wrap:anywhere] rounded-xl bg-[color:var(--surface-2)] p-3 text-sm">
                                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-[color:var(--muted)]">Registry says</span>
                                <span className="font-semibold">{m.title}</span>
                                <span className="mt-1 block text-xs text-[color:var(--muted)]">{m.authors.slice(0, 4).join(', ')}{m.authors.length > 4 ? ' et al.' : ''} · {m.year ?? 'n.d.'} · {m.venue || m.source}{m.citationCount !== null ? ` · cited ${m.citationCount}×` : ''}</span>
                              </div>
                            )}
                          </div>
                          {r.issues.length > 0 && <ul className="mt-2.5 space-y-1 text-sm">{r.issues.map((x) => <li key={x} className="flex gap-2 break-words"><span aria-hidden className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bar-${r.status}`} /><span>{x}</span></li>)}</ul>}
                          {r.claimAlignment !== null && r.citation.claimSentence && (
                            <p className="mt-2.5 rounded-xl border border-[color:var(--border)] p-2.5 text-xs">
                              <strong>Topic match ({r.alignmentMethod === 'onnx-minilm' ? 'embedding' : 'word overlap'}, {r.claimAlignment}%):</strong> “{r.citation.claimSentence}”
                              <span className="block text-[color:var(--muted)]">Compares topics with the {r.alignmentBasis === 'abstract' ? 'abstract' : 'title'}. {r.claimNli ? '' : 'Load the claim-check model in Settings to test whether the abstract contradicts the sentence.'}</span>
                            </p>
                          )}
                          {r.claimNli && (
                            <p className={`mt-2.5 rounded-xl border p-2.5 text-xs font-medium ${isContradiction(r.claimNli) ? 's-HALLUCINATED' : 'border-[color:var(--border)] text-[color:var(--muted)]'}`}>
                              {isContradiction(r.claimNli)
                                ? 'Claim check: a sentence of the abstract may contradict yours. The check is imperfect and can raise false alarms, so read the source before deciding.'
                                : 'Claim check: no sentence of the abstract contradicts yours. This does not prove the source supports it.'}
                            </p>
                          )}
                          {r[format] && r.status !== 'RETRACTED' && (
                            <div className="no-print mt-3 flex flex-wrap gap-2">
                              {r.status === 'MISMATCH' && findInText(text, r.citation.raw) && pendingFix !== r.citation.id && (
                                <button id={`use-${r.citation.id}`} className="btn btn-primary" onClick={() => requestFix(r)}>{copied === 'fix-' + r.citation.id ? <Check aria-hidden className="h-4 w-4" /> : <Wand2 aria-hidden className="h-4 w-4" />}{copied === 'fix-' + r.citation.id ? 'Replaced in your text' : 'Use registry version'}</button>
                              )}
                              {pendingFix === r.citation.id && (
                                <div className="w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-2)] p-3 text-xs">
                                  <p className="font-semibold">Confirm replacement ({format.toUpperCase()}):</p>
                                  <p className="mt-1 line-through opacity-75">{r.citation.raw}</p>
                                  <p className="mt-1 font-medium text-[color:var(--ok)]">{r[format].replace(/\n/g, ' ')}</p>
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    <button autoFocus className="btn btn-primary" onClick={() => confirmFix(r)}><Check aria-hidden className="h-4 w-4" />Confirm replace</button>
                                    <button className="btn" onClick={() => setPendingFix(null)}>Cancel</button>
                                  </div>
                                </div>
                              )}
                              {undoMap[r.citation.id] && (
                                <><button autoFocus className="btn" onClick={() => undoFix(r.citation.id)}>Undo replacement</button>
                                <p role="status" className="w-full text-xs font-semibold text-[color:var(--ok)]">Replaced in your text. This card still shows the earlier check: verify again to re-check.</p></>
                              )}
                              <button className="btn" onClick={() => { void navigator.clipboard.writeText(r[format]); setCopied(r.citation.id); setTimeout(() => setCopied(''), 1500); }}>
                                {copied === r.citation.id ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}{copied === r.citation.id ? 'Copied' : 'Copy citation'}
                              </button>
                              <details className="w-full text-xs"><summary className="cursor-pointer font-semibold text-[color:var(--muted)]">Preview registry citation</summary>
                                <pre className="mt-1 whitespace-pre-wrap break-words rounded-xl bg-[color:var(--surface-2)] p-2.5">{r[format]}</pre></details>
                            </div>
                          )}
                        </li>
                      );
                    })}
                    {loading && Array.from({ length: Math.min(3, progress.total - progress.done) }).map((_, i) => (
                      <li key={`sk${i}`} aria-hidden className="card p-4"><div className="shimmer mb-2 h-5 w-28 rounded-full" /><div className="shimmer mb-1.5 h-3.5 w-full rounded" /><div className="shimmer h-3.5 w-2/3 rounded" /></li>
                    ))}
                  </ul>
                  {!shown.length && !loading && <p className="card p-6 text-center text-sm text-[color:var(--muted)]">No references match this filter. <button className="font-semibold underline" onClick={() => { setFilter('ALL'); setQuery(''); }}>Clear filters</button></p>}
                </section>
              )}
              <section aria-labelledby="in-h" className={`no-print min-w-0 ${started ? 'lg:col-span-4' : ''}`}><div className={started ? 'lg:sticky lg:top-20' : ''}>{inputCard}</div></section>
            </div>
          </div>
        )}

        {tab === 'evaluation' && (
          <section role="tabpanel" id="panel-evaluation" aria-labelledby="tab-evaluation" className="card p-5 rise">
            <h1 className="font-serif text-2xl font-bold">Held-out test results</h1>
            <p className="mt-1 text-sm text-[color:var(--muted)]">
              {evaluation.metrics.items} references in six citation styles (APA, IEEE, Vancouver, Harvard, MLA, Chicago), drawn at random from Crossref and held out while the checks were developed (the test half was run twice; fixes in between were prompted by first-run failures, so treat the figures as optimistic; see the README history), with the code of {evaluation.date.slice(0, 10)}. Brackets show 95% Wilson confidence intervals.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {METRICS.map(([key, label, what]) => {
                const m = metrics[key];
                return m ? (
                  <div key={key} className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-2)] p-4">
                    <div className="text-sm font-semibold">{label}</div>
                    <div className="mt-1 font-serif text-3xl font-bold text-[color:var(--brand)]">{m.rate}%</div>
                    <div className="text-xs text-[color:var(--muted)]">{m.k} of {m.n} · CI {m.ci95[0]}–{m.ci95[1]}%</div>
                    <p className="mt-2 text-xs text-[color:var(--muted)]">{what}</p>
                  </div>
                ) : null;
              })}
            </div>
            <p className="mt-3 text-sm text-[color:var(--muted)]">
              One of the 100 "fabricated" references is a real book the model recalled correctly (Bishop, <em>Pattern Recognition and Machine Learning</em>); the tool correctly verified it and it is counted as a miss here. Two earlier real papers of this kind were removed as label errors before the final run (see the README). Corrupted references where only one co-author was changed are the weakest case.</p>
            <h2 className="mt-6 font-serif text-lg font-bold">Real-world bibliographies (three cohorts, re-measured)</h2>
            <p className="mt-1 text-sm text-[color:var(--muted)]">
              Publisher-formatted synthetic tests are cleaner than real manuscripts. Three Crossref cohorts, measured with v9.7; the parsing rules were developed on these lists, so they are not held out. Percentages are over completed checks only; “unchecked” rows hit a registry rate limit. Some real DOI references are still reported as Conflicting and need a human look.
            </p>
            <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Real-world cohort results">
              <table className="w-full text-left text-sm">
                <thead><tr><th className="p-1">Cohort</th><th className="p-1">Completed / unchecked</th><th className="p-1">DOI added: verified</th><th className="p-1">DOI added: conflicting</th><th className="p-1">Wrongly “fabricated”</th></tr></thead>
                <tbody>
                  {COHORTS.map(([name, m]) => {
                    const fake = m.printed__with_id.wrongly_called_fabricated.k + m.printed__no_id.wrongly_called_fabricated.k + m.with_doi__with_id.wrongly_called_fabricated.k + m.with_doi__no_id.wrongly_called_fabricated.k;
                    return (
                      <tr key={name}><th scope="row" className="p-1">{name}</th><td className="p-1">{m.completed} / {m.unable}</td><td className="p-1">{m.with_doi__with_id.verified.rate}%</td><td className="p-1">{m.with_doi__with_id.mismatch.rate}%</td><td className="p-1">{fake} of {m.completed}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <h2 className="mt-6 font-serif text-lg font-bold">Claim check (optional model)</h2>
            <p className="mt-1 text-sm text-[color:var(--muted)]">120 held-out pairs of a claim sentence and a paper. The check flags a sentence when a sentence of the abstract contradicts it. Thresholds were chosen on separate development pairs.</p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              <li>Opposite finding flagged: {claimEval.test.contradiction.flagged} of {claimEval.test.contradiction.n}</li>
              <li>False alarm on a correct sentence: {claimEval.test.support.flagged} of {claimEval.test.support.n}</li>
              <li>Sentence matched with a paper from the wrong source flagged: {claimEval.test.wrong_source.flagged} of {claimEval.test.wrong_source.n}</li>
            </ul>
            <p className="mt-2 text-sm font-medium text-[color:var(--text)]">The check is imperfect: it can flag a correct sentence, for example when the abstract also describes other work. It never changes a reference's status and cannot prove support. Read the source.</p>
            <p className="mt-4 text-sm text-[color:var(--muted)]">Dataset, scripts and per-reference outcomes are in the <code>eval/</code> folder of the repository.</p>
          </section>
        )}

        {tab === 'about' && (
          <section role="tabpanel" id="panel-about" aria-labelledby="tab-about" className="space-y-3 card p-5 rise text-sm text-[color:var(--muted)]">
            <h1 className="font-serif text-2xl font-bold text-[color:var(--text)]">How it works, and where it stops</h1>
            <p>Each reference is looked up by DOI (including automatic arXiv ID → DataCite DOI resolution) or by title in <strong>Crossref, DataCite, OpenAlex, and Europe PMC</strong> (a DOI unknown to Crossref and DataCite is also checked at doi.org). The record found is compared with what you cited: normalized title (including harmless UK/US spelling variants), author surnames, official publication years (published-online, published-print, issued), and retraction flags.</p>
            <p><strong>Verified</strong> means the record matches; for title-less STEM citations whose DOI resolves and whose author and year agree, it is labelled <strong>Verified (DOI only — title not comparable)</strong>. <strong>Unverified (not in registries)</strong> means no matching record was found — <em>not</em> an accusation of fabrication. <strong>Conflicting metadata</strong> means a record exists, but title, author, year, or volume differs. <strong>Likely fabricated</strong> is reserved strictly for strong affirmative conflicts (an explicit DOI returning 404 in Crossref and DataCite with no title match, or a resolved DOI where <em>both</em> title and author disagree). Journal names and page numbers are not compared. <strong>Retracted</strong> flags officially retracted works, and <strong>Could not verify</strong> marks temporary network/rate-limit errors with retry.</p>
            <p>The topic match shows whether the cited work is about the same subject as your sentence, nothing more. Always verify flagged items by hand before submitting.</p>
            <p>No paid or hosted language model is used. Two optional small models (all-MiniLM-L6-v2 for topic match, nli-deberta-v3-xsmall for the claim check) are downloaded once from jsDelivr / Hugging Face (which sees your IP address) and run locally in your browser; they never change a verdict.</p>
          </section>
        )}
      </main>
      <footer className="no-print mx-auto max-w-6xl px-4 pb-8 pt-2 text-center text-xs text-[color:var(--muted)] sm:px-6">
        <FileText aria-hidden className="mr-1 inline h-3.5 w-3.5" />Data from Crossref, DataCite, OpenAlex and Europe PMC. Verdicts are evidence, not proof: always check the source.
      </footer>
    </div>
  );
}
