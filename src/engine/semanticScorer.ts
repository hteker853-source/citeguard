/**
 * Privacy-first in-browser semantic similarity scorer.
 * Uses @huggingface/transformers (Xenova/all-MiniLM-L6-v2 ONNX WebAssembly) when enabled,
 * with a fast deterministic lexical-cosine fallback so verification never blocks.
 */

let embedderPromise: Promise<any> | null = null;
let modelStatus: 'idle' | 'loading' | 'ready' | 'fallback' = 'idle';

export function getSemanticModelStatus() {
  return modelStatus;
}

export async function preloadLocalModel(onProgress?: (pct: number) => void): Promise<boolean> {
  if (modelStatus === 'ready') return true;
  try {
    modelStatus = 'loading';
    if (!embedderPromise) {
      const modUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/+esm';
      const { pipeline, env } = await import(/* @vite-ignore */ modUrl);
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
