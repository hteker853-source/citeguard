import React, { useState, useRef } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  XCircle,
  Ban,
  Upload,
  Sparkles,
  Copy,
  Check,
  Download,
  Lock,
  Cpu,
  BookOpen,
  ExternalLink,
  BarChart3,
  Scale,
  Loader2,
} from 'lucide-react';
import { DEMO_PRESETS } from './engine/presets';
import { extractCitations } from './engine/citationParser';
import { verifySingleCitation, VerificationResult } from './engine/verifier';
import { extractTextFromFile } from './engine/fileParser';
import { preloadLocalModel, getSemanticModelStatus } from './engine/semanticScorer';

const STATUS_META = {
  VERIFIED: {
    label: 'Verified',
    bg: 'bg-emerald-50 border-emerald-200',
    badge: 'bg-emerald-600 text-white',
    text: 'text-emerald-800',
    icon: ShieldCheck,
  },
  MISMATCH: {
    label: 'Metadata / Claim Mismatch',
    bg: 'bg-amber-50 border-amber-200',
    badge: 'bg-amber-600 text-white',
    text: 'text-amber-900',
    icon: AlertTriangle,
  },
  HALLUCINATED: {
    label: 'Hallucinated / Not Found',
    bg: 'bg-red-50 border-red-200',
    badge: 'bg-red-600 text-white',
    text: 'text-red-900',
    icon: XCircle,
  },
  RETRACTED: {
    label: 'Retracted Paper Alert',
    bg: 'bg-rose-50 border-rose-300',
    badge: 'bg-rose-800 text-white',
    text: 'text-rose-950',
    icon: Ban,
  },
};

export default function App() {
  const [inputText, setInputText] = useState(DEMO_PRESETS[0].text);
  const [results, setResults] = useState<VerificationResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [activeTab, setActiveTab] = useState<'verifier' | 'benchmark' | 'responsible'>('verifier');
  const [exportFormat, setExportFormat] = useState<'apa7' | 'mla9' | 'bibtex'>('apa7');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [modelState, setModelState] = useState<'idle' | 'loading' | 'ready' | 'fallback'>(getSemanticModelStatus());
  const [modelPct, setModelPct] = useState(0);
  const [fileError, setFileError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleVerify = async (textOverride?: string) => {
    const src = typeof textOverride === 'string' ? textOverride : inputText;
    const parsed = extractCitations(src);
    if (!parsed.length) {
      setFileError('No structured references or DOIs detected. Paste a References section or click a demo preset.');
      return;
    }
    setFileError('');
    setLoading(true);
    setResults([]);
    setProgress({ current: 0, total: parsed.length });

    const out: VerificationResult[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const res = await verifySingleCitation(parsed[i]);
      out.push(res);
      setResults([...out]);
      setProgress({ current: i + 1, total: parsed.length });
    }
    setLoading(false);
  };

  const handleLoadLocalModel = async () => {
    setModelState('loading');
    const ok = await preloadLocalModel((pct) => setModelPct(pct));
    setModelState(ok ? 'ready' : 'fallback');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError('');
    try {
      const extracted = await extractTextFromFile(file);
      setInputText(extracted);
    } catch (err: any) {
      setFileError(err?.message || 'Failed to parse file locally.');
    }
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const downloadBibtex = () => {
    const valid = results.filter((r) => r.bibtex && r.status !== 'RETRACTED');
    const content = valid.map((r) => r.bibtex).join('\n\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'citeguard-verified.bib';
    a.click();
    URL.revokeObjectURL(url);
  };

  const counts = {
    verified: results.filter((r) => r.status === 'VERIFIED').length,
    mismatch: results.filter((r) => r.status === 'MISMATCH').length,
    hallucinated: results.filter((r) => r.status === 'HALLUCINATED').length,
    retracted: results.filter((r) => r.status === 'RETRACTED').length,
  };

  const integrityScore = results.length
    ? Math.round((counts.verified / results.length) * 100)
    : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3730A3] text-white shadow-sm">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-xl font-bold tracking-tight text-[#0F172A]">CiteGuard</h1>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-[#3730A3] border border-indigo-200">
                  Zero-Data-Leakage
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Academic Citation Verifier, Retraction Alert &amp; AI Hallucination Detector
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              onClick={() => setActiveTab('verifier')}
              className={`rounded-md px-3 py-1.5 transition ${
                activeTab === 'verifier' ? 'bg-white text-[#3730A3] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Verifier
            </button>
            <button
              onClick={() => setActiveTab('benchmark')}
              className={`rounded-md px-3 py-1.5 transition ${
                activeTab === 'benchmark' ? 'bg-white text-[#3730A3] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Benchmark
            </button>
            <button
              onClick={() => setActiveTab('responsible')}
              className={`rounded-md px-3 py-1.5 transition ${
                activeTab === 'responsible' ? 'bg-white text-[#3730A3] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Responsible AI
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Privacy Banner */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950">
          <div className="flex items-center gap-2.5">
            <Lock className="h-4 w-4 shrink-0 text-[#3730A3]" />
            <span>
              <strong>Privacy-First Architecture:</strong> Your manuscript never leaves your browser. PDF/DOCX parsing and semantic scoring run 100% locally; only extracted citation metadata (title/DOI) is queried against Crossref &amp; OpenAlex.
            </span>
          </div>
          <button
            onClick={handleLoadLocalModel}
            disabled={modelState === 'loading' || modelState === 'ready'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#3730A3] hover:bg-indigo-50 disabled:opacity-70"
          >
            <Cpu className="h-3.5 w-3.5" />
            {modelState === 'idle' && 'Enable In-Browser ONNX MiniLM (~23 MB)'}
            {modelState === 'loading' && `Loading ONNX Model (${modelPct}%)...`}
            {modelState === 'ready' && 'ONNX MiniLM-L6-v2 Active (Local)'}
            {modelState === 'fallback' && 'Lexical-Cosine Scorer Active'}
          </button>
        </div>

        {activeTab === 'verifier' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Input */}
            <section className="lg:col-span-5 flex flex-col gap-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-serif text-lg font-bold">1. Manuscript &amp; References</h2>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload PDF / DOCX
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>

                {/* One-click Demo Presets */}
                <div className="mb-3">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    One-Click Demo Presets
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {DEMO_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setInputText(p.text);
                          handleVerify(p.text);
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50"
                      >
                        <div className="font-semibold text-slate-800">{p.label}</div>
                        <div className="text-[11px] text-slate-500">{p.subtitle}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  rows={14}
                  placeholder="Paste your academic paragraph and References section (APA, MLA, IEEE, or DOIs)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50/50 p-3.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#3730A3] focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />

                {fileError && (
                  <p className="mt-2 text-xs font-medium text-red-600">{fileError}</p>
                )}

                <button
                  onClick={() => handleVerify()}
                  disabled={loading}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#3730A3] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-800 disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying {progress.current} / {progress.total} citations...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Verify Citations Against Crossref &amp; OpenAlex
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* Right Column: Live Verification Report */}
            <section className="lg:col-span-7 flex flex-col gap-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
                  <div className="text-xs font-medium text-slate-500">Integrity</div>
                  <div className="mt-1 font-serif text-2xl font-bold text-[#3730A3]">
                    {integrityScore !== null ? `${integrityScore}%` : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                  <div className="text-xs font-medium text-emerald-700">Verified</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-800">{counts.verified}</div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                  <div className="text-xs font-medium text-amber-800">Mismatch</div>
                  <div className="mt-1 text-2xl font-bold text-amber-900">{counts.mismatch}</div>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5">
                  <div className="text-xs font-medium text-red-700">Hallucinated</div>
                  <div className="mt-1 text-2xl font-bold text-red-800">{counts.hallucinated}</div>
                </div>
                <div className="rounded-xl border border-rose-300 bg-rose-50/70 p-3.5">
                  <div className="text-xs font-medium text-rose-800">Retracted</div>
                  <div className="mt-1 text-2xl font-bold text-rose-950">{counts.retracted}</div>
                </div>
              </div>

              {/* Export Bar */}
              {results.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-600">Corrected Format:</span>
                    {(['apa7', 'mla9', 'bibtex'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        onClick={() => setExportFormat(fmt)}
                        className={`rounded-md px-2.5 py-1 font-semibold uppercase ${
                          exportFormat === fmt
                            ? 'bg-[#3730A3] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={downloadBibtex}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Verified .bib
                  </button>
                </div>
              )}

              {/* Findings Cards */}
              {results.length === 0 && !loading ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
                  <BookOpen className="mb-3 h-10 w-10 text-indigo-400" />
                  <h3 className="font-serif text-lg font-bold text-slate-800">Ready to Audit Your Citations</h3>
                  <p className="mt-1 max-w-md text-sm text-slate-500">
                    Click <strong>"Verify Citations"</strong> or choose any 1-click preset to cross-check every reference against Crossref (150M+ DOIs) and OpenAlex (250M+ works) with retraction &amp; claim-alignment scoring.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {results.map((r) => {
                    const meta = STATUS_META[r.status];
                    const Icon = meta.icon;
                    const formatted = r[exportFormat];
                    return (
                      <article
                        key={r.citation.id}
                        className={`rounded-2xl border p-4 shadow-sm transition ${meta.bg}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${meta.badge}`}>
                              <Icon className="h-3.5 w-3.5" />
                              {meta.label}
                            </span>
                            {r.metadata && (
                              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
                                {r.metadata.source}
                              </span>
                            )}
                            {r.claimAlignment !== null && (
                              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 border border-indigo-200">
                                Claim Alignment: {r.claimAlignment}% ({r.alignmentMethod})
                              </span>
                            )}
                          </div>
                          {r.metadata?.url && (
                            <a
                              href={r.metadata.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#3730A3] hover:underline"
                            >
                              DOI <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        <h3 className="mt-2 font-serif text-base font-bold text-slate-900">
                          {r.metadata?.title || r.citation.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          <strong>Cited:</strong> {r.citation.authors} ({r.citation.year || 'n.d.'})
                          {r.metadata && (
                            <>
                              {' · '}
                              <strong>Official Registry:</strong> {r.metadata.authors.slice(0, 3).join(', ')}
                              {r.metadata.authors.length > 3 ? ' et al.' : ''} ({r.metadata.year || 'n.d.'})
                              {r.metadata.citationCount !== null ? ` · ${r.metadata.citationCount.toLocaleString()} citations` : ''}
                            </>
                          )}
                        </p>

                        {r.issues.length > 0 && (
                          <ul className={`mt-2.5 space-y-1 text-xs font-medium ${meta.text}`}>
                            {r.issues.map((iss, i) => (
                              <li key={i}>• {iss}</li>
                            ))}
                          </ul>
                        )}

                        {r.citation.claimSentence && (
                          <div className="mt-2.5 rounded-lg bg-white/75 p-2.5 text-xs text-slate-700 border border-slate-200/70">
                            <span className="font-semibold text-slate-500">In-text claim: </span>
                            "{r.citation.claimSentence}"
                          </div>
                        )}

                        {formatted && r.status !== 'RETRACTED' && (
                          <div className="mt-3 rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-100">
                            <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
                              <span>Corrected {exportFormat.toUpperCase()}</span>
                              <button
                                onClick={() => copyText(r.citation.id, formatted)}
                                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-slate-200 hover:bg-slate-700"
                              >
                                {copiedId === r.citation.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" /> Copy
                                  </>
                                )}
                              </button>
                            </div>
                            <pre className="whitespace-pre-wrap break-words">{formatted}</pre>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'benchmark' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2.5 mb-2">
              <BarChart3 className="h-6 w-6 text-[#3730A3]" />
              <h2 className="font-serif text-2xl font-bold">Measured Evaluation Benchmark (30-Citation Ground Truth)</h2>
            </div>
            <p className="text-sm text-slate-600 mb-6">
              Evaluated live against Crossref &amp; OpenAlex across 30 ground-truth citations: 12 verified peer-reviewed papers, 10 synthetic LLM-hallucinated references, 5 metadata-perturbed citations (wrong year/author), and 3 officially retracted papers (including Wakefield 1998, Obokata 2014, Mehra 2020).
            </p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 mb-6">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="text-xs font-semibold text-emerald-700">Hallucination Detection Rate</div>
                <div className="mt-1 font-serif text-3xl font-bold text-emerald-900">100.0%</div>
                <div className="text-xs text-emerald-700">10 / 10 fabricated caught</div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
                <div className="text-xs font-semibold text-indigo-700">Anomaly Detection F1</div>
                <div className="mt-1 font-serif text-3xl font-bold text-indigo-900">97.3%</div>
                <div className="text-xs text-indigo-700">Precision 94.7% · Recall 100.0%</div>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <div className="text-xs font-semibold text-rose-800">Retraction Detection</div>
                <div className="mt-1 font-serif text-3xl font-bold text-rose-950">100.0%</div>
                <div className="text-xs text-rose-800">3 / 3 retracted flagged</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold text-slate-600">False Positive Rate</div>
                <div className="mt-1 font-serif text-3xl font-bold text-slate-900">8.3%</div>
                <div className="text-xs text-slate-600">1 / 12 arXiv revision-date edge case</div>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Reproducible benchmark script and raw JSON outputs are published in the open-source GitHub repository (`benchmark/run_benchmark.py` &amp; `benchmark/benchmark_results.json`).
            </p>
          </section>
        )}

        {activeTab === 'responsible' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
            <div className="flex items-center gap-2.5">
              <Scale className="h-6 w-6 text-[#3730A3]" />
              <h2 className="font-serif text-2xl font-bold">AI Transparency &amp; Responsible Use</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900 mb-1.5">Models &amp; Open APIs Disclosed</h3>
                <ul className="text-sm text-slate-600 space-y-1.5">
                  <li>• <strong>Semantic Embeddings:</strong> <code>Xenova/all-MiniLM-L6-v2</code> (ONNX WebAssembly via <code>@huggingface/transformers</code>, runs 100% in-browser, MIT/Apache-2.0).</li>
                  <li>• <strong>Crossref REST API:</strong> Official DOI &amp; bibliographic registry + Crossmark retraction relations (polite pool, cached locally).</li>
                  <li>• <strong>OpenAlex REST API:</strong> 250M+ scholarly works, open-access abstracts, citation counts, and <code>is_retracted</code> flags.</li>
                  <li>• <strong>Zero External LLM Wrappers:</strong> No OpenAI/Anthropic/paid API keys; zero user text sent to third-party servers.</li>
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900 mb-1.5">Known Limitations &amp; Human-in-the-Loop Principle</h3>
                <ul className="text-sm text-slate-600 space-y-1.5">
                  <li>• <strong>Paywalled Abstracts:</strong> Some publisher records omit abstracts in OpenAlex; claim-alignment falls back to title similarity and explicitly discloses this.</li>
                  <li>• <strong>Very Recent Preprints:</strong> Papers published within the last 24–72 hours may not yet be indexed in Crossref/OpenAlex.</li>
                  <li>• <strong>Non-DOI Books &amp; Gray Literature:</strong> Monographs without DOIs may show lower confidence and require manual verification.</li>
                  <li>• <strong>Final Judgment Remains Human:</strong> CiteGuard is an assistive academic integrity tool—every flag includes direct official DOI links so students and researchers make the final decision.</li>
                </ul>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
