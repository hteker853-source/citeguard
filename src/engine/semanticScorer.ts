/**
 * Privacy-first in-browser semantic similarity scorer.
 * Uses @huggingface/transformers (Xenova/all-MiniLM-L6-v2 ONNX WebAssembly) when enabled,
 * with a fast deterministic lexical-cosine fallback so verification never blocks.
 */

let embedderPromise: Promise<any> | null = null;
let nliPromise: Promise<any> | null = null;
let nliStatus: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';

type TransformersLoader = () => Promise<any>;
/** The browser loads the library from a CDN; tests running under Node supply their own loader. */
let loadTransformers: TransformersLoader = () => import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/+esm');
export function setTransformersLoader(fn: TransformersLoader) {
  loadTransformers = fn;
}
let modelStatus: 'idle' | 'loading' | 'ready' | 'fallback' = 'idle';

export function getSemanticModelStatus() {
  return modelStatus;
}

export async function preloadLocalModel(onProgress?: (pct: number) => void): Promise<boolean> {
  if (modelStatus === 'ready') return true;
  try {
    modelStatus = 'loading';
    if (!embedderPromise) {
      const { pipeline, env } = await loadTransformers();
      env.allowLocalModels = false;
      embedderPromise = pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        progress_callback: (info: any) => {
          if (onProgress && typeof info?.progress === 'number') {
            onProgress(Math.round(info.progress));
          }
        },
      });
    }
    await embedderPromise;
    modelStatus = 'ready';
    return true;
  } catch (err) {
    console.warn('Local ONNX model fallback to lexical cosine:', err);
    modelStatus = 'fallback';
    return false;
  }
}

function tokenize(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'were', 'been',
    'into', 'their', 'which', 'these', 'such', 'also', 'than', 'when', 'where',
    'however', 'furthermore', 'studies', 'paper', 'results', 'using', 'based',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.has(w));
}

export function lexicalCosine(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (!ta.length || !tb.length) return 0;
  const fa = new Map<string, number>();
  const fb = new Map<string, number>();
  for (const w of ta) fa.set(w, (fa.get(w) || 0) + 1);
  for (const w of tb) fb.set(w, (fb.get(w) || 0) + 1);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of fa) {
    na += v * v;
    if (fb.has(k)) dot += v * fb.get(k)!;
  }
  for (const v of fb.values()) nb += v * v;
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function dotProduct(a: Float32Array | number[], b: Float32Array | number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/**
 * Computes semantic alignment (0..100) between an in-text claim sentence and the verified paper's
 * title + abstract. Uses local ONNX MiniLM embeddings when loaded, otherwise calibrated lexical cosine.
 */
export async function scoreClaimAlignment(
  claim: string,
  paperTitle: string,
  paperAbstract: string
): Promise<{ score: number; method: 'onnx-minilm' | 'lexical-cosine' }> {
  const target = `${paperTitle}. ${paperAbstract || ''}`.trim();
  if (!claim || !target) return { score: 0, method: 'lexical-cosine' };

  if (modelStatus === 'ready' && embedderPromise) {
    try {
      const extractor = await embedderPromise;
      const outA = await extractor(claim.slice(0, 512), { pooling: 'mean', normalize: true });
      const outB = await extractor(target.slice(0, 1024), { pooling: 'mean', normalize: true });
      const sim = Math.max(0, Math.min(1, dotProduct(outA.data, outB.data)));
      return { score: Math.round(sim * 100), method: 'onnx-minilm' };
    } catch (_) {}
  }

  const lex = lexicalCosine(claim, target);
  // Calibrate lexical cosine into intuitive 0-100 alignment range
  const calibrated = Math.min(96, Math.round(Math.pow(lex, 0.55) * 100));
  return { score: calibrated, method: 'lexical-cosine' };
}

export function getNliStatus() {
  return nliStatus;
}

/** Loads the small natural-language-inference model (about 90 MB, cached by the browser). */
export async function preloadNliModel(onProgress?: (pct: number) => void): Promise<boolean> {
  if (nliStatus === 'ready') return true;
  try {
    nliStatus = 'loading';
    if (!nliPromise) {
      const { pipeline, env } = await loadTransformers();
      env.allowLocalModels = false;
      nliPromise = pipeline('text-classification', 'Xenova/nli-deberta-v3-xsmall', {
        progress_callback: (info: any) => {
          if (onProgress && typeof info?.progress === 'number') onProgress(Math.round(info.progress));
        },
      });
    }
    await nliPromise;
    nliStatus = 'ready';
    return true;
  } catch (err) {
    console.warn('NLI model unavailable:', err);
    nliStatus = 'failed';
    return false;
  }
}

export interface NliScores {
  entailment: number;
  contradiction: number;
}

/** Strongest entailment and contradiction of the claim against any single sentence of the abstract (0..100). */
export async function scoreClaimNli(claim: string, title: string, abstract: string): Promise<NliScores | null> {
  if (nliStatus !== 'ready' || !nliPromise || !claim) return null;
  const clf = await nliPromise;
  const sentences = [title, ...(abstract || '').split(/(?<=[.!?])\s+/)].map((x) => x.trim()).filter((x) => x.length > 20).slice(0, 14);
  let entailment = 0;
  let contradiction = 0;
  for (const premise of sentences) {
    const inputs = clf.tokenizer(premise.slice(0, 600), { text_pair: claim.slice(0, 400), truncation: true, max_length: 320 });
    const logits: Float32Array = (await clf.model(inputs)).logits.data;
    const exps = Array.from(logits).map((v) => Math.exp(v - Math.max(...logits)));
    const total = exps.reduce((x, y) => x + y, 0);
    const labels: Record<string, string> = clf.model.config.id2label || {};
    exps.forEach((e, i) => {
      const label = String(labels[i] ?? '').toLowerCase();
      if (label.startsWith('entail')) entailment = Math.max(entailment, e / total);
      if (label.startsWith('contra')) contradiction = Math.max(contradiction, e / total);
    });
  }
  return { entailment: Math.round(entailment * 100), contradiction: Math.round(contradiction * 100) };
}
