import { ParsedCitation } from './citationParser';
import { NliScores, scoreClaimAlignment, scoreClaimNli } from './semanticScorer';

/** Chosen on the development claim pairs (eval/results_nli.json). */
export const NLI_CONTRADICTION_THRESHOLD = 98;
export const NLI_MAX_ENTAILMENT = 10;
export const isContradiction = (n: NliScores | null | undefined) =>
  Boolean(n && n.contradiction >= NLI_CONTRADICTION_THRESHOLD && n.entailment < NLI_MAX_ENTAILMENT);

export type VerificationStatus =
  | 'VERIFIED'
  | 'MISMATCH'
  | 'HALLUCINATED'
  | 'NOT_FOUND'
  | 'RETRACTED'
  | 'UNABLE_TO_VERIFY';

export interface VerifiedMetadata {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi: string;
  url: string;
  isRetracted: boolean;
  citationCount: number | null;
  abstract: string;
  abstractAvailable: boolean;
  source: 'Crossref + OpenAlex' | 'Crossref' | 'DataCite + OpenAlex' | 'DataCite' | 'OpenAlex' | 'Europe PMC';
}

export interface VerificationResult {
  citation: ParsedCitation;
  status: VerificationStatus;
  doiOnlyVerified?: boolean;
  titleSimilarity: number;
  claimAlignment: number | null;
  alignmentMethod: 'onnx-minilm' | 'lexical-cosine' | null;
  alignmentBasis: 'abstract' | 'title-only' | null;
  claimNli?: NliScores | null;
  issues: string[];
  metadata: VerifiedMetadata | null;
  apa7: string;
  mla9: string;
  bibtex: string;
}

/** Optional free OpenAlex key, kept only in this browser. Without it title search has a small shared daily budget. */
export const OPENALEX_KEY_STORAGE = 'citeguard_openalex_key';

const CACHE_PREFIX = 'citeguard_v2_';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

type FetchOutcome<T> = { ok: true; data: T } | { ok: false; notFound: boolean; error: string };

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function getCached<T>(key: string): { hit: boolean; value: T | null } {
  const st = getStorage();
  if (!st) return { hit: false, value: null };
  try {
    const raw = st.getItem(CACHE_PREFIX + key);
    if (!raw) return { hit: false, value: null };
    const parsed = JSON.parse(raw);
    if (Date.now() - (parsed.ts || 0) > CACHE_TTL_MS) {
      st.removeItem(CACHE_PREFIX + key);
      return { hit: false, value: null };
    }
    return { hit: true, value: parsed.val };
  } catch {
    return { hit: false, value: null };
  }
}

function setCached(key: string, val: any) {
  const st = getStorage();
  if (!st) return;
  try {
    st.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), val }));
  } catch {}
}

export function stripDiacritics(s: string): string {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[‐-―−]/g, '-').replace(/[‘’]/g, "'");
}

const UK_US_MAP: Record<string, string> = {
  disc: 'disk', discs: 'disks', colour: 'color', colours: 'colors', coloured: 'colored',
  behaviour: 'behavior', behaviours: 'behaviors', behavioural: 'behavioral',
  analyse: 'analyze', analysed: 'analyzed', analysing: 'analyzing',
  modelling: 'modeling', modelled: 'modeled', centre: 'center', centres: 'centers',
  organisation: 'organization', organisations: 'organizations', organisational: 'organizational',
  optimisation: 'optimization', optimise: 'optimize', optimised: 'optimized',
  programme: 'program', programmes: 'programs', tumour: 'tumor', tumours: 'tumors',
  catalogue: 'catalog', defence: 'defense', grey: 'gray', fibre: 'fiber', fibres: 'fibers',
  characterisation: 'characterization', characterise: 'characterize', characterised: 'characterized',
  localisation: 'localization', localised: 'localized', generalisation: 'generalization',
  visualisation: 'visualization', synchronised: 'synchronized', synchronisation: 'synchronization',
  normalised: 'normalized', normalisation: 'normalization', polarised: 'polarized', polarisation: 'polarization',
};

function normalizeTitle(t: string): string {
  const cleaned = stripDiacritics(t).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.split(' ').map((w) => UK_US_MAP[w] || w).join(' ');
}

export function titleTokenJaccard(a: string, b: string): number {
  const sa = new Set(normalizeTitle(a).split(' ').filter((w) => w.length > 2));
  const sb = new Set(normalizeTitle(b).split(' ').filter((w) => w.length > 2));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function reconstructAbstract(inverted: Record<string, number[]> | null | undefined): string {
  if (!inverted || typeof inverted !== 'object') return '';
  const words: string[] = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const pos of positions) words[pos] = word;
  }
  return words.filter(Boolean).join(' ').slice(0, 1600);
}

/**
 * Crossref's public pool allows about one list query per second, one at a time, and its throttling responses carry no
 * CORS header (the browser only sees a network error). List queries are therefore serialised and retried.
 */
/** Contact address for Crossref/OpenAlex polite pools. Defaults to the project's dedicated bot contact; users can override in Settings. */
export const CONTACT_STORAGE = 'citeguard_contact';
export const DEFAULT_POLITE_CONTACT = '265907797+hteker853-source@users.noreply.github.com';
const withContact = (url: string) => {
  const m = getStorage()?.getItem(CONTACT_STORAGE)?.trim() || DEFAULT_POLITE_CONTACT;
  return m && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) ? `${url}${url.includes('?') ? '&' : '?'}mailto=${encodeURIComponent(m)}` : url;
};
let crossrefQueue: Promise<unknown> = Promise.resolve();
let openAlexQueue: Promise<unknown> = Promise.resolve();
/** Set once OpenAlex answered "daily budget used": further calls would only fail, so skip them for this session. */
let openAlexExhausted = false;
export const resetRegistryState = () => { openAlexExhausted = false; };
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function fetchJsonSafe(url: string): Promise<FetchOutcome<any>> {
  if (url.startsWith('https://api.openalex.org/')) {
    if (openAlexExhausted) return { ok: false, notFound: false, error: 'HTTP 429 (service limit reached)' };
    const turn = openAlexQueue.then(async () => {
      if (openAlexExhausted) return { ok: false, notFound: false, error: 'HTTP 429 (service limit reached)' } as FetchOutcome<any>;
      let out = await fetchOnce(withContact(url));
      for (let attempt = 1; attempt <= 2 && !out.ok && !out.notFound; attempt++) {
        await sleep(1000 * attempt); // queued exponential backoff on 429 / 5xx / timeout
        out = await fetchOnce(withContact(url));
      }
      if (!out.ok && !out.notFound && /429/.test(out.error)) openAlexExhausted = true;
      await sleep(120); // ≤ ~8 requests/s, under OpenAlex's 10/s guideline
      return out;
    });
    openAlexQueue = turn.catch(() => undefined);
    return turn;
  }
  if (url.startsWith('https://api.crossref.org/works/')) {
    let out = await fetchOnce(withContact(url));
    for (let attempt = 1; attempt <= 2 && !out.ok && !out.notFound; attempt++) {
      await sleep(1000 * attempt);
      out = await fetchOnce(withContact(url));
    }
    return out;
  }
  if (!url.startsWith('https://api.crossref.org/works?')) {
    let out = await fetchOnce(url);
    for (let attempt = 1; attempt <= 1 && !out.ok && !out.notFound; attempt++) {
      await sleep(1000);
      out = await fetchOnce(url);
    }
    return out;
  }
  const turn = crossrefQueue.then(async () => {
    let out = await fetchOnce(withContact(url));
    for (let attempt = 1; attempt <= 2 && !out.ok && !out.notFound; attempt++) {
      await sleep(1500 * attempt);
      out = await fetchOnce(withContact(url));
    }
    await sleep(1100);
    return out;
  });
  crossrefQueue = turn.catch(() => undefined);
  return turn;
}

async function fetchOnce(url: string): Promise<FetchOutcome<any>> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20000), // a hung registry must not stall the whole queue
    });
    if (res.status === 404) {
      return { ok: false, notFound: true, error: 'HTTP 404' };
    }
    if (!res.ok) {
      return { ok: false, notFound: false, error: `HTTP ${res.status}` };
    }
    return { ok: true, data: await res.json() };
  } catch (err: any) {
    return { ok: false, notFound: false, error: err?.name === 'TimeoutError' ? 'Timed out after 20 s' : err?.message || 'Network error' };
  }
}

async function fetchCrossrefByDoi(doi: string): Promise<FetchOutcome<any>> {
  const key = `cr_doi_${doi.toLowerCase()}`;
  const c = getCached<any>(key);
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached 404' };

  const out = await fetchJsonSafe(
    `https://api.crossref.org/works/${encodeURIComponent(doi)}`
  );
  if (out.ok) {
    setCached(key, out.data?.message || null);
    return { ok: true, data: out.data?.message || null };
  }
  if (out.notFound) setCached(key, null); // Only cache genuine 404s, NEVER transient 429/5xx/offline!
  return out;
}

/** arXiv, Zenodo, OSF, figshare… register DOIs at DataCite, not Crossref. Mapped to a Crossref-shaped record. */
async function fetchDataCiteByDoi(doi: string): Promise<FetchOutcome<any>> {
  const key = `dc_doi_${doi.toLowerCase()}`;
  const c = getCached<any>(key);
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached 404' };
  const out = await fetchJsonSafe(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`);
  if (!out.ok) {
    if (out.notFound) setCached(key, null);
    return out;
  }
  const a = out.data?.data?.attributes;
  if (!a) return { ok: false, notFound: true, error: 'empty' };
  const rec = {
    DOI: a.doi || doi,
    title: [a.titles?.[0]?.title || ''],
    author: (a.creators || []).map((x: any) => ({ given: x.givenName || '', family: x.familyName || x.name || '', name: x.familyName ? undefined : x.name })),
    issued: { 'date-parts': [[a.publicationYear || null]] },
    'container-title': [a.container?.title || a.publisher || ''],
    type: 'posted-content',
    publisher: a.publisher || '',
    _source: 'datacite',
  };
  setCached(key, rec);
  return { ok: true, data: rec };
}

const compact = (t: string) => normalizeTitle(t).replace(/ /g, '');
const plain = (t: string) => (t || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function authorNames(cr: any): string[] {
  return Array.isArray(cr?.author)
    ? cr.author.map((a: any) => a.name || `${a.given ? a.given + ' ' : ''}${a.family || ''}`.trim()).filter(Boolean)
    : [];
}

const hasName = (names: string[], surname: string) => {
  // Whole words only (or a run of them, "van der Berg"): "Li" must not match "Oliver".
  const want = compact(surname);
  return Boolean(want) && names.some((n) => {
    const words = normalizeTitle(n).split(' ').filter(Boolean);
    return words.some((_, i) => words.slice(i).some((__, j) => words.slice(i, i + j + 1).join('') === want));
  });
};

/** Title similarity that tolerates omitted subtitles, publisher suffixes, and punctuation/diacritic deltas. */
function cleanPublisherSuffix(s: string): string {
  return s
    .replace(/\[(?:online|internet|epub|preprint|electronic resource)\]/gi, ' ')
    .replace(/\((?:\d+(?:st|nd|rd|th)\s+ed\.?|eds?\.?|revised|updated)\)/gi, ' ')
    .trim();
}

function mainTitleOnly(s: string): string {
  const m = s.match(/^([^:—–]{15,}?)\s*[:—–]\s+.+$/);
  return m ? m[1].trim() : s;
}

function rawTitleRecall(raw: string, official: string): number {
  const offToks = normalizeTitle(official).split(' ').filter((w) => w.length > 2 && !BENIGN_STOPWORDS.has(w));
  if (offToks.length < 2) return 0;
  const rawNorm = normalizeTitle(raw);
  const rawSet = new Set(rawNorm.split(' '));
  let hits = 0;
  for (const w of offToks) {
    if (rawSet.has(w) || (w.length >= 5 && rawNorm.includes(w))) hits++;
  }
  return hits / offToks.length;
}

function titleScore(cited: string, official: string): number {
  const c0 = cleanPublisherSuffix(cited), o0 = cleanPublisherSuffix(official);
  const pairs: [string, string][] = [
    [c0, o0],
    [mainTitleOnly(c0), mainTitleOnly(o0)],
    [c0, mainTitleOnly(o0)],
    [mainTitleOnly(c0), o0],
  ];
  let best = 0;
  for (const [a, b] of pairs) {
    const c = compact(a), o = compact(b);
    if (!c || !o) continue;
    if (c === o || (c.length > 20 && (o.startsWith(c) || c.startsWith(o)))) return 1;
    const s = titleTokenJaccard(a, b);
    if (s > best) best = s;
  }
  return best;
}

/** Words of the cited title that the official title does not contain (catches "not", swapped or invented words). */
const BENIGN_STOPWORDS = new Set(['the', 'of', 'in', 'on', 'for', 'and', 'to', 'an', 'by', 'at', 'as', 'from', 'with', 'a', 'or', 'its', 'their', 'into', 'via', 'using', 'based']);
const NEGATION_WORDS = new Set(['not', 'no', 'never', 'without', 'non', 'un', 'fail', 'fails', 'failed', 'false', 'negative']);
export function extraTitleWords(cited: string, official: string): string[] {
  const c0 = cleanPublisherSuffix(cited), o0 = cleanPublisherSuffix(official);
  if (compact(o0).includes(compact(c0))) return [];
  const words = new Set(normalizeTitle(o0).split(' '));
  const joined = compact(o0);
  return normalizeTitle(c0)
    .split(' ')
    .filter((w) => w.length > 1 && !words.has(w) && !(w.length >= 3 && joined.includes(w) && (w.length > 4 || BENIGN_STOPWORDS.has(w))));
}

async function searchCrossrefByTitle(title: string, authorLast: string, citedYear: number | null, seen: Reissue[]): Promise<FetchOutcome<any>> {
  const q = `${title} ${authorLast}`.trim();
  const key = `cr_q_${normalizeTitle(q)}_${citedYear ?? ''}`;
  const c = getCached<any>(key);
  if (c.hit) seen.push(...(getCached<Reissue[]>(`${key}_r`).value || []));
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached miss' };

  const out = await fetchJsonSafe(
    `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=8`
  );
  if (!out.ok) return out;

  const items = out.data?.message?.items || [];
  let matched: any = null;
  let bestRank = 0;
  const shortTitle = normalizeTitle(title).split(' ').length <= 4;
  const skipped: Reissue[] = [];
  for (const item of items) {
    if (/^(peer-review|component)$/.test(item.type || '')) continue;
    const candTitle = plain(Array.isArray(item.title) ? item.title[0] : item.title || '');
    if (/^(review of|book review)/i.test(candTitle)) continue;
    const sim = titleScore(title, candTitle);
    const sameAuthor = hasName(authorNames(item), authorLast);
    // A short title ("Deep learning") matches many works, so it only counts together with the author.
    if (sim < 0.58 || (shortTitle && !sameAuthor)) continue;
    if (isLaterReissue(item, citedYear) && isSameWork(item, title, authorLast)) { skipped.push({ doi: item.DOI, year: issuedYear(item)! }); continue; }
    const rank = sim + (sameAuthor ? 0.5 : 0) + (item.type === 'reference-entry' ? -0.2 : 0);
    if (rank > bestRank) {
      bestRank = rank;
      matched = item;
    }
  }
  seen.push(...skipped);
  setCached(`${key}_r`, skipped);
  setCached(key, matched);
  return matched ? { ok: true, data: matched } : { ok: false, notFound: true, error: 'no match' };
}

const issuedYear = (rec: any): number | null => rec?.issued?.['date-parts']?.[0]?.[0] ?? null;

/**
 * A "posted content" record dated two or more years after the year the work is otherwise known by is a later
 * re-posting with its own DOI, not the publication that was cited.
 */
export function isLaterReissue(rec: any, knownYear: number | null | undefined): boolean {
  const y = issuedYear(rec);
  return rec?.type === 'posted-content' && typeof knownYear === 'number' && y !== null && y - knownYear >= 2;
}

type Reissue = { doi: string; year: number };

/** Re-postings are only recognised for the same work: same first author and a near-identical title. */
function isSameWork(rec: any, title: string, authorLast: string): boolean {
  const recTitle = plain(Array.isArray(rec?.title) ? rec.title[0] : rec?.title || '');
  return titleScore(title, recTitle) >= 0.9 && (!authorLast || hasName(authorNames(rec).slice(0, 1), authorLast));
}

async function searchCrossrefByTitleOnly(title: string, authorLast: string, citedYear: number | null, seen: Reissue[]): Promise<FetchOutcome<any>> {
  const key = `cr_t_${normalizeTitle(title)}_${citedYear ?? ''}`;
  const c = getCached<any>(key);
  if (c.hit) seen.push(...(getCached<Reissue[]>(`${key}_r`).value || []));
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached miss' };
  const out = await fetchJsonSafe(`https://api.crossref.org/works?query.title=${encodeURIComponent(title)}&rows=5`);
  if (!out.ok) return out;
  const items = out.data?.message?.items || [];
  let matched: any = null;
  let bestRank = 0;
  const skipped: Reissue[] = [];
  for (const item of items) {
    if (/^(peer-review|component)$/.test(item.type || '')) continue;
    const candTitle = plain(Array.isArray(item.title) ? item.title[0] : item.title || '');
    const sim = titleScore(title, candTitle);
    const sameAuthor = !authorLast || hasName(authorNames(item), authorLast);
    if (sim < 0.72 || !sameAuthor) continue;
    if (isLaterReissue(item, citedYear) && isSameWork(item, title, authorLast)) { skipped.push({ doi: item.DOI, year: issuedYear(item)! }); continue; }
    const rank = sim + (sameAuthor ? 0.4 : 0);
    if (rank > bestRank) { bestRank = rank; matched = item; }
  }
  seen.push(...skipped);
  setCached(`${key}_r`, skipped);
  setCached(key, matched);
  return matched ? { ok: true, data: matched } : { ok: false, notFound: true, error: 'no match' };
}

async function searchEuropePmcByTitle(title: string, authorLast: string): Promise<FetchOutcome<any>> {
  const q = `TITLE:"${title.slice(0, 120)}"${authorLast ? ` AND AUTH:${authorLast}` : ''}`;
  const key = `epmc_q_${normalizeTitle(q)}`;
  const c = getCached<any>(key);
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached miss' };
  const out = await fetchJsonSafe(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=5`);
  if (!out.ok) return out;
  const items = out.data?.resultList?.result || [];
  let matched: any = null;
  let bestRank = 0;
  for (const it of items) {
    if (!it?.title) continue;
    const candTitle = plain(String(it.title).replace(/\.$/, ''));
    const sim = titleScore(title, candTitle);
    const authorStr = String(it.authorString || '');
    const sameAuthor = !authorLast || authorStr.toLowerCase().includes(authorLast.toLowerCase());
    if (sim < 0.72 || !sameAuthor) continue;
    const rank = sim + (sameAuthor ? 0.4 : 0);
    if (rank > bestRank) {
      bestRank = rank;
      matched = {
        _source: 'Europe PMC',
        title: [candTitle],
        author: authorStr.split(/,\s*/).filter(Boolean).map((n) => {
          const parts = n.trim().split(/\s+/);
          let cut = parts.length;
          while (cut > 1 && /^[\p{Lu}.\-]{1,4}$/u.test(parts[cut - 1])) cut--;
          return { family: parts.slice(0, cut).join(' ') || n, given: parts.slice(cut).join(' ') };
        }),
        issued: it.pubYear ? { 'date-parts': [[Number(it.pubYear)]] } : undefined,
        DOI: it.doi || undefined,
        URL: it.doi ? `https://doi.org/${it.doi}` : undefined,
        'container-title': it.journalTitle ? [String(it.journalTitle)] : [],
        abstract: it.abstractText || undefined,
      };
    }
  }
  setCached(key, matched);
  return matched ? { ok: true, data: matched } : { ok: false, notFound: true, error: 'no match' };
}

/** DOIs from other agencies (JaLC, mEDRA, KISTI…) 404 at Crossref and DataCite; ask the DOI system itself. null: no answer. */
async function doiRegistered(doi: string): Promise<boolean | null> {
  const out = await fetchJsonSafe(`https://doi.org/api/handles/${encodeURIComponent(doi)}`);
  if (out.ok) return out.data?.responseCode === 1;
  return out.notFound ? false : null;
}

async function fetchOpenAlex(doi: string | null, title: string): Promise<FetchOutcome<any>> {
  const key = doi ? `oa_doi_${doi.toLowerCase()}` : `oa_t_${normalizeTitle(title)}`;
  const c = getCached<any>(key);
  if (c.hit) return c.value ? { ok: true, data: c.value } : { ok: false, notFound: true, error: 'cached miss' };

  const url = doi
    ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`
    : `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=4`;

  const apiKey = getStorage()?.getItem(OPENALEX_KEY_STORAGE)?.trim();
  const out = await fetchJsonSafe(apiKey ? `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(apiKey)}` : url);
  if (!out.ok) {
    if (out.notFound) setCached(key, null);
    return out;
  }

  let work = doi ? out.data : null;
  if (!doi && Array.isArray(out.data?.results)) {
    let bestSim = 0;
    for (const w of out.data.results) {
      const sim = titleTokenJaccard(title, w.display_name || w.title || '');
      if (sim > bestSim) {
        bestSim = sim;
        work = w;
      }
    }
    if (bestSim < 0.58) work = null;
  }
  setCached(key, work);
  return work ? { ok: true, data: work } : { ok: false, notFound: true, error: 'no match' };
}

/**
 * Checks official Crossref retraction metadata on the retracted work itself (`updated-by`, `relation.is-retracted-by`,
 * or publisher-prefixed "RETRACTED:" title).
 */
export function detectCrossrefRetraction(cr: any): boolean {
  if (!cr) return false;
  const rel = cr.relation || {};
  if (rel['is-retracted-by'] && Array.isArray(rel['is-retracted-by']) && rel['is-retracted-by'].length > 0) {
    return true;
  }
  const updatedBy = cr['updated-by'] || [];
  if (Array.isArray(updatedBy) && updatedBy.some((u: any) => /retract/i.test(u?.type || u?.label || ''))) {
    return true;
  }
  const title = Array.isArray(cr.title) ? cr.title[0] : cr.title || '';
  if (/^(retracted|withdrawn)\s*[:\-]/i.test(title)) return true;
  return false;
}

/** Some publishers register the retraction notice without marking the original record, so ask for notices too. */
async function hasRetractionNotice(doi: string): Promise<boolean | null> {
  if (!doi) return false;
  const key = `cr_upd_${doi.toLowerCase()}`;
  const c = getCached<boolean>(key);
  if (c.hit) return Boolean(c.value);
  const out = await fetchJsonSafe(`https://api.crossref.org/works?filter=updates:${encodeURIComponent(doi)}&rows=20`);
  if (!out.ok) return out.notFound ? false : null; // null: the service did not answer
  const retracted = (out.data?.message?.items || []).some((item: any) =>
    (item['update-to'] || []).some((u: any) => u?.DOI?.toLowerCase() === doi.toLowerCase() && /^(retraction|withdrawal|removal)$/i.test(u?.type || ''))
  );
  setCached(key, retracted);
  return retracted;
}

/**
 * Surnames from an author list in any common shape: "Smith, J., & Lee, K." (APA, Harvard), "J. Smith, K. Lee, and M. Wu" (IEEE),
 * "Smith J, Lee K, et al." (Vancouver), "Smith, John, Kim Lee, and Mia Wu" (MLA, Chicago). Single words are ignored
 * because they may be given names or mononyms.
 */
export function listedSurnames(authors: string): string[] {
  const cleanedAuthors = authors.replace(/\b(?:19|20)\d{2}[a-z]?\b/g, ' ').replace(/\bet al\.?/gi, ' ').trim();
  const apaMatches = [...cleanedAuthors.matchAll(/(\p{L}[\p{L}'’\- ]*?),\s*(?:\p{Lu}(?:\.|(?=\s|$))[\s-]*)+/gu)];
  const apa = apaMatches
    .map((m) => m[1].replace(/^(?:and|&)\s+/, '').trim())
    .filter((n) => n.replace(/[^\p{L}]/gu, '').length > 1 && !/^(jr|sr|eds?)$/i.test(n) && !/^\d+$/.test(n));
  if (apa.length >= 2) {
    // Capture any trailing last author after the last APA match (e.g., ", & Ren" without initials)
    const lastMatch = apaMatches[apaMatches.length - 1];
    const tail = cleanedAuthors.slice((lastMatch.index ?? 0) + lastMatch[0].length).replace(/^[\s,;.&]+|\s+and\s+/gi, ' ').trim();
    if (tail && !tail.includes(',')) {
      const tailTokens = tail.split(/\s+/).filter((t) => !/^(?:and|&|\p{Lu}\.?|\d+)$/u.test(t));
      const tailSurname = tailTokens[tailTokens.length - 1]?.replace(/[.,;]+$/, '').trim() || '';
      if (tailSurname.replace(/[^\p{L}]/gu, '').length > 1 && !/^(jr|sr|eds?)$/i.test(tailSurname) && !apa.includes(tailSurname)) {
        apa.push(tailSurname);
      }
    }
    return apa;
  }
  if (apa.length === 1 && /^\s*\p{L}[\p{L}'’\- ]*,\s*(?:\p{Lu}\.?[\s-]*)+\s*$/u.test(cleanedAuthors)) return apa;
  const pieces = cleanedAuthors
    .split(/\s*,\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*/)
    .map((x) => x.trim())
    .filter(Boolean);
  const out: string[] = [];
  pieces.forEach((piece, i) => {
    // "Surname, Given M. M.": the second piece is the given name of the surname before it.
    if (i > 0 && /^\p{Lu}\p{Ll}+(?:\s+\p{Lu}\.)+$/u.test(piece) && /^\p{Lu}[\p{L}'’\-]+$/u.test(pieces[i - 1])) return;
    const trailing = piece.match(/^(.+?)\s+(?:\p{Lu}(?:[-.]?\p{Lu}){1,3}\p{Ll}?|\p{Lu}|\p{Lu}\s+\p{Lu}(?:\s+\p{Lu})?)$/u); // Vancouver "Smith JA", "Flemming H-C", "Ghosh P K"
    const tokens = piece.split(/\s+/).filter((t) => !/^(?:\p{Lu}\.?|\p{Lu}[-]\p{Lu}|\d+)$/u.test(t));
    const surname = (trailing ? trailing[1] : tokens[tokens.length - 1] || '').replace(/[.,;]+$/, '').trim();
    if (!surname || surname.replace(/[^\p{L}]/gu, '').length < 2 || /^\d+$/.test(surname) || /^(jr|sr|eds?|in|vol|no|pp?)$/i.test(surname)) return;
    if (i === 0) out.push(surname);
    else if (piece.split(/\s+/).length >= 2) out.push(surname);
  });
  return out;
}

const PARTICLE_RE = /^(van|von|de|der|den|del|della|da|di|dos|du|la|le|el|al|bin|ibn|ten|ter)$/i;

const ORG_RE = /\b(organi[sz]ation|association|institute|society|committee|consortium|university|ministry|agency|council|foundation|group|network|collaboration|department|commission|centers?|centres?)\b/i;

function toApaAuthor(fullName: string): string {
  if (ORG_RE.test(fullName)) return fullName.trim();
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  let cut = parts.length - 1;
  while (cut > 1 && PARTICLE_RE.test(parts[cut - 1])) cut--;
  const last = parts.slice(cut).join(' ');
  const initials = parts
    .slice(0, cut)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(' ');
  return `${last}, ${initials}`;
}

export function formatCitations(meta: VerifiedMetadata) {
  const authors = meta.authors.length ? meta.authors : ['Unknown'];
  const yr = meta.year || 'n.d.';

  // Valid APA 7 author formatting (up to 20 authors, or first 19 ... & last; concise <=3 for display)
  const apaList = authors.map(toApaAuthor);
  let apaAuthors = apaList[0];
  if (apaList.length === 2) apaAuthors = `${apaList[0]}, & ${apaList[1]}`;
  else if (apaList.length > 2 && apaList.length <= 20) {
    apaAuthors = `${apaList.slice(0, -1).join(', ')}, & ${apaList[apaList.length - 1]}`;
  } else if (apaList.length > 20) {
    apaAuthors = `${apaList.slice(0, 19).join(', ')}, ... ${apaList[apaList.length - 1]}`;
  }
  const apa7 = `${apaAuthors} (${yr}). ${meta.title}.${meta.venue ? ` ${meta.venue}${meta.volume ? `, ${meta.volume}${meta.issue ? `(${meta.issue})` : ''}` : ''}${meta.pages ? `, ${meta.pages}` : ''}.` : ''} ${meta.doi ? `https://doi.org/${meta.doi}` : meta.url}`.trim();

  // Valid MLA 9 author formatting
  const firstParts = authors[0].trim().split(/\s+/);
  let mlaCut = firstParts.length - 1;
  while (mlaCut > 1 && PARTICLE_RE.test(firstParts[mlaCut - 1])) mlaCut--;
  const firstMla =
    firstParts.length > 1 && !ORG_RE.test(authors[0])
      ? `${firstParts.slice(mlaCut).join(' ')}, ${firstParts.slice(0, mlaCut).join(' ')}`
      : authors[0];
  const mlaAuthors =
    authors.length === 1
      ? firstMla
      : authors.length === 2
      ? `${firstMla}, and ${authors[1]}`
      : `${firstMla}, et al.`;
  const mla9 = `${mlaAuthors}. "${meta.title}." ${meta.venue ? meta.venue + ', ' : ''}${meta.volume ? `vol. ${meta.volume}, ` : ''}${meta.issue ? `no. ${meta.issue}, ` : ''}${yr}${meta.pages ? `, pp. ${meta.pages}` : ''}${meta.doi ? `, https://doi.org/${meta.doi}` : ''}.`;

  const firstLast = stripDiacritics(firstParts[firstParts.length - 1] || 'ref')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const bibKey = `${firstLast}${meta.year || 'nd'}`;
  const bibtex = `@article{${bibKey},\n  author  = {${authors.join(' and ')}},\n  title   = {${meta.title}},\n  journal = {${meta.venue || 'Preprint / Repository'}},\n  year    = {${yr}},\n  doi     = {${meta.doi}}\n}`;

  return { apa7, mla9, bibtex };
}

export async function verifySingleCitation(cit: ParsedCitation): Promise<VerificationResult> {
  let cr: any = null;
  let oa: any = null;
  let hadTransientError = false;
  let errorDetails: string[] = [];

  // A reference with neither a title nor a DOI gives a registry search nothing to match on.
  if (cit.titleless && !cit.doi) {
    return {
      citation: cit,
      status: 'UNABLE_TO_VERIFY',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: ['This reference prints no title and no DOI, so it cannot be checked automatically. Verify it by hand; this is not a sign of fabrication.'],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  // 1. If a DOI was provided, query OpenAlex & Crossref directly by DOI first (never overwrite a valid DOI!)
  let doiConfirmed404ByRegistrars = false;
  let citedDoiRecordSeen = false;
  if (cit.doi) {
    let [crOut, oaOut] = await Promise.all([
      fetchCrossrefByDoi(cit.doi),
      fetchOpenAlex(cit.doi, cit.title),
    ]);
    let dcNotFound = false;
    if (!crOut.ok && crOut.notFound) {
      const dcOut = await fetchDataCiteByDoi(cit.doi); // preprint/dataset DOIs live at DataCite
      if (dcOut.ok) crOut = dcOut;
      else if (dcOut.notFound) dcNotFound = true;
      else {
        hadTransientError = true;
        errorDetails.push(`DataCite: ${dcOut.error}`);
      }
    }
    if (!crOut.ok && crOut.notFound && dcNotFound) {
      const registered = await doiRegistered(cit.doi);
      if (registered === false) doiConfirmed404ByRegistrars = true;
      else if (registered === null) {
        hadTransientError = true;
        errorDetails.push('doi.org: no answer');
      }
    }
    if (crOut.ok) cr = crOut.data;
    else if (!crOut.notFound) {
      hadTransientError = true;
      errorDetails.push(`Crossref: ${crOut.error}`);
    }
    citedDoiRecordSeen = crOut.ok || oaOut.ok;
    if (oaOut.ok) oa = oaOut.data;
    else if (!oaOut.notFound && !doiConfirmed404ByRegistrars) {
      // If Crossref+DataCite already confirmed the explicit DOI does not exist (both 404),
      // DOI-bearing decisions do NOT depend on OpenAlex (even when OpenAlex returns 429).
      hadTransientError = true;
      errorDetails.push(`OpenAlex: ${oaOut.error}`);
    }
  }

  // 2. No DOI (or DOI unknown): Unmetered registries FIRST (Crossref bibliographic -> Crossref title -> Europe PMC).
  // OpenAlex is ONLY used as a last fallback when all three unmetered registries miss!
  let openAlexUnavailable = false;
  const reissues: Reissue[] = [];
  if (!cr && !oa) {
    const crSearch = await searchCrossrefByTitle(cit.title, cit.firstAuthorLast, cit.year, reissues);
    if (crSearch.ok) cr = crSearch.data;
    else {
      if (!crSearch.notFound) {
        hadTransientError = true;
        errorDetails.push(`Crossref: ${crSearch.error}`);
      }
      if (cit.title.length >= 12) {
        const crTitle = await searchCrossrefByTitleOnly(cit.title, cit.firstAuthorLast, cit.year, reissues);
        if (crTitle.ok) cr = crTitle.data;
        else {
          if (!crTitle.notFound) {
            hadTransientError = true;
            errorDetails.push(`Crossref title: ${crTitle.error}`);
          }
          const epmc = await searchEuropePmcByTitle(cit.title, cit.firstAuthorLast);
          if (epmc.ok) cr = epmc.data;
          else if (!epmc.notFound) {
            hadTransientError = true;
            errorDetails.push(`Europe PMC: ${epmc.error}`);
          }
        }
      }
      // Last fallback: OpenAlex (only for DOI-less / unresolved title lookup; never blocks DOI 404 decisions)
      if (!cr && !oa && !doiConfirmed404ByRegistrars) {
        const oaSearch = await fetchOpenAlex(null, cit.title);
        if (oaSearch.ok) oa = oaSearch.data;
        else if (!oaSearch.notFound) {
          openAlexUnavailable = true;
          hadTransientError = true;
          errorDetails.push(`OpenAlex: ${oaSearch.error}`);
        }
      }
    }
  }

  // A DOI we found ourselves (not one the author cited) must not point at a later re-posting of the work.
  if (!cit.doi && (cr?.DOI || oa?.doi)) {
    const doi = String(cr?.DOI || oa.doi).replace(/^https?:\/\/doi\.org\//i, '');
    let rec = cr;
    if (!rec) {
      const out = await fetchCrossrefByDoi(doi);
      if (out.ok) rec = out.data;
    }
    if (!oa) {
      const out = await fetchOpenAlex(doi, cit.title);
      if (out.ok) oa = out.data;
    }
    const known = [cit.year, oa?.publication_year].filter((y): y is number => typeof y === 'number');
    if (known.length && isLaterReissue(rec, Math.min(...known)) && isSameWork(rec, cit.title, cit.firstAuthorLast)) {
      reissues.push({ doi, year: issuedYear(rec)! });
      cr = null;
      oa = null;
    }
  }
  // With the re-posting set aside, a merely similar title by someone else is not a match either.
  if (!cit.doi && reissues.length && cr && cit.firstAuthorLast && !hasName(authorNames(cr).slice(0, 1), cit.firstAuthorLast)) {
    cr = null;
    oa = null;
  }
  if (!cr && !oa && !cit.doi && reissues.length) {
    return {
      citation: cit,
      status: 'UNABLE_TO_VERIFY',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [
        `Only a later re-posting of this title was found (DOI ${reissues[0].doi}, dated ${reissues[0].year}). It is not the original publication, so no DOI was added. Check the original by hand; this is not a sign of fabrication.`,
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  // 3. Explicit DOI confirmed 404 by BOTH authoritative DOI registrars (Crossref + DataCite) with no title match -> HALLUCINATED
  //    even if OpenAlex is rate-limited (429)!
  if (!cr && !oa && cit.doi && doiConfirmed404ByRegistrars) {
    return {
      citation: cit,
      status: 'HALLUCINATED',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [
        `Provided DOI (${cit.doi}) returned 404 at both Crossref and DataCite, and no matching title was found in Crossref or Europe PMC.`,
        'Strong fabrication signal: non-existent DOI confirmed by authoritative DOI registrars.',
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  // 4. If any registry failed due to 429 rate-limit / 5xx / network / timeout and no record was found -> UNABLE_TO_VERIFY (never NOT_FOUND or HALLUCINATED!)
  if (!cr && !oa && hadTransientError) {
    const isLimit = openAlexUnavailable || errorDetails.some((e) => /429|limit/i.test(e));
    return {
      citation: cit,
      status: 'UNABLE_TO_VERIFY',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [
        isLimit
          ? `Could not verify (service limit) — ${errorDetails.join('; ')}. Not treated as missing or fabricated; please retry.`
          : `Could not verify (temporary registry error) — ${errorDetails.join('; ')}. Please retry.`,
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  // 5. Not found in registries (DOI-less entry absent from Crossref, Europe PMC, and OpenAlex with zero transient errors)
  if (!cr && !oa) {
    const confirmedFakeDoi = Boolean(cit.doi && doiConfirmed404ByRegistrars && !hadTransientError);
    return {
      citation: cit,
      status: confirmedFakeDoi ? 'HALLUCINATED' : 'NOT_FOUND',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [
        confirmedFakeDoi
          ? `Provided DOI (${cit.doi}) returned 404 across Crossref, DataCite, and OpenAlex, and no matching title was found.`
          : openAlexUnavailable
          ? 'Not found in Crossref (OpenAlex could not be searched due to rate limit) — books, preprints, and grey literature were not covered.'
          : 'Not found in Crossref, DataCite, or OpenAlex — unverified (books, workshops, and grey literature are often absent from open registries).',
        confirmedFakeDoi
          ? 'Strong fabrication signal: non-existent DOI with no matching scholarly record.'
          : 'Verify manually before citing; absence from open registries is not proof of fabrication.',
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  // Enrich missing counterpart when one registry matched
  const resolvedDoi =
    (cr?.DOI || (oa?.doi ? oa.doi.replace(/^https?:\/\/doi\.org\//i, '') : '') || (doiConfirmed404ByRegistrars ? '' : cit.doi) || '').trim();
  const doiSwapped = Boolean(cit.doi && resolvedDoi && resolvedDoi.toLowerCase() !== cit.doi.toLowerCase());
  if (cit.doi && !citedDoiRecordSeen && !doiConfirmed404ByRegistrars && hadTransientError) {
    return {
      citation: cit,
      status: 'UNABLE_TO_VERIFY',
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [`Could not verify (service limit) — the cited DOI (${cit.doi}) could not be looked up: ${errorDetails.join('; ')}. Please retry.`],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }
  if (!oa && resolvedDoi) {
    const oaExtra = await fetchOpenAlex(resolvedDoi, cit.title);
    if (oaExtra.ok) oa = oaExtra.data;
  }

  const officialTitle = plain(
    (Array.isArray(cr?.title) ? cr.title[0] : cr?.title) || oa?.display_name || oa?.title || cit.title
  );
  const subtitle = plain(Array.isArray(cr?.subtitle) ? cr.subtitle[0] : '');
  const fullTitle = subtitle ? `${officialTitle}: ${subtitle}` : officialTitle;

/** The cited surname must be a whole name (or run of names, "van der Berg", "Zhang Wei") of the first author. */
function isSurnameOf(cited: string, author: string): boolean {
  const words = stripDiacritics(author).toLowerCase().split(/[\s,.]+/).map((w) => w.replace(/[^a-z-]/g, '')).filter(Boolean);
  const runs = words.flatMap((_, i) => words.slice(i).map((__, j) => words.slice(i, i + j + 1).join('').replace(/-/g, '')));
  return runs.includes(cited) || words.some((w) => w.split('-').includes(cited));
}

function looksTitlelessOrStub(cit: ParsedCitation): boolean {
  const t = (cit.title || '').trim();
  if (cit.titleless || t.length < 18) return true;
  const words = normalizeTitle(t).split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w));
  if (words.length < 3) return true;
  // Common STEM title-less citation stubs: "J. Am. Chem. Soc. 136, 1234", "A&A, 567, A12", "Phys. Rev. B 89"
  if (/^(?:[A-Z][a-z]{0,4}\.\s*){2,}/.test(t) && /\d{2,}/.test(t)) return true;
  if (/^(?:a&a|apj|mnras|prl|jacs|angew|pnas|nat\.|phys\.|chem\.|proc\.|ieee\b)/i.test(t) && words.length <= 6) return true;
  return false;
}

  const parsedTitleSim = Math.round(Math.max(titleScore(cit.title, officialTitle), titleScore(cit.title, fullTitle)) * 100);
  const rawRecall = Math.round(Math.max(rawTitleRecall(cit.raw, officialTitle), rawTitleRecall(cit.raw, fullTitle)) * 100);
  // If the parser sliced cit.title imperfectly but the official title genuinely appears in cit.raw, avoid false fabrication accusation.
  const titleSim = Math.max(parsedTitleSim, rawRecall >= 65 ? rawRecall : 0);

  const crAuthors = authorNames(cr);
  const oaAuthors: string[] = Array.isArray(oa?.authorships)
    ? oa.authorships.map((a: any) => a?.author?.display_name).filter(Boolean)
    : [];
  const officialAuthors = crAuthors.length ? crAuthors : oaAuthors;

  const crYears = [
    cr?.published?.['date-parts']?.[0]?.[0],
    cr?.['published-print']?.['date-parts']?.[0]?.[0],
    cr?.['published-online']?.['date-parts']?.[0]?.[0],
    cr?.issued?.['date-parts']?.[0]?.[0],
  ].filter((y): y is number => typeof y === 'number');
  const crYear = crYears[0] || null;
  const oaYear: number | null = oa?.publication_year || null;
  const officialYear: number | null = oaYear || crYear || null;

  const officialVenue =
    (Array.isArray(cr?.['container-title']) ? cr['container-title'][0] : cr?.['container-title']) ||
    oa?.primary_location?.source?.display_name ||
    '';

  const arxivYearMatch = resolvedDoi.match(/arXiv\.(\d{2})\d{2}\./i);
  const arxivYear = arxivYearMatch ? 2000 + parseInt(arxivYearMatch[1], 10) : null;
  // Accept any official registry year (published-online, published-print, issued, OpenAlex, arXiv) — handles
  // real online-first vs print ±1 yr differences without accepting arbitrary ±1 yr corruptions on single-date papers.
  const reposted = Boolean(cit.doi) && isLaterReissue(cr, Math.min(...[cit.year, oaYear].filter((y): y is number => typeof y === 'number')));
  const validYears = new Set([...crYears, oaYear, arxivYear].filter((y): y is number => typeof y === 'number'));
  const listedYear = !cit.year || validYears.size === 0 || validYears.has(cit.year);
  // One year apart on the same DOI, title and author is an issue-year convention, not a different work.
  const sameWork = Boolean(cit.doi) && resolvedDoi.toLowerCase() === cit.doi!.toLowerCase() && titleSim >= 85;

  const normCitedFirst = stripDiacritics(cit.firstAuthorLast || '').toLowerCase().replace(/[^a-z]/g, '');
  const rawWords = new Set(stripDiacritics(cit.raw).toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 2));
  const isStub = looksTitlelessOrStub(cit);
  // Only fall back to raw-text author scanning for genuinely titleless/unmatched stubs (titleSim < 45):
  // a short real title like "Deep learning" (titleSim >= 45) must strictly match the official first author.
  const firstOfficialLast = stripDiacritics((officialAuthors[0] || '').split(/\s+/).pop() || '').toLowerCase().replace(/[^a-z]/g, '');
  const authorAgrees =
    !officialAuthors.length ||
    normCitedFirst.length < 2 ||
    isSurnameOf(normCitedFirst, officialAuthors[0]) ||
    (isStub && titleSim < 45 && firstOfficialLast.length >= 3 && rawWords.has(firstOfficialLast));

  const yearAgrees = listedYear || (sameWork && authorAgrees && [...validYears].some((y) => Math.abs(y - cit.year!) === 1));

  const flagged = Boolean(oa?.is_retracted || detectCrossrefRetraction(cr));
  const notice = flagged ? true : await hasRetractionNotice(resolvedDoi);
  const isRetracted = notice === true;
  const abstract = reconstructAbstract(oa?.abstract_inverted_index) || (typeof cr?.abstract === 'string' ? cr.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');
  const abstractAvailable = abstract.length >= 40;

  const buildMeta = (): VerifiedMetadata => ({
    title: officialTitle,
    authors: officialAuthors,
    year: officialYear,
    venue: officialVenue,
    volume: cr?.volume || oa?.biblio?.volume || '',
    issue: cr?.issue || oa?.biblio?.issue || '',
    pages: cr?.page || [oa?.biblio?.first_page, oa?.biblio?.last_page].filter(Boolean).join('-'),
    doi: resolvedDoi,
    url: resolvedDoi ? `https://doi.org/${resolvedDoi}` : oa?.id || '',
    isRetracted,
    citationCount: typeof oa?.cited_by_count === 'number' ? oa.cited_by_count : null,
    abstract,
    abstractAvailable,
    source: cr?._source === 'Europe PMC'
      ? 'Europe PMC'
      : cr?._source === 'datacite'
      ? (oa ? 'DataCite + OpenAlex' : 'DataCite')
      : (cr && oa ? 'Crossref + OpenAlex' : cr ? 'Crossref' : 'OpenAlex'),
  });

  // 5. Low title overlap (<45%): distinguish title-less/unparseable DOI citations from true fabrications!
  //    - If DOI resolved and title was not printed / could not be parsed (and author+year agree) -> Verified (by DOI only)
  //    - If DOI resolved and author+year agree despite title delta -> MISMATCH (Conflicting metadata, not fabricated)
  //    - Reserve HALLUCINATED ("Likely fabricated") strictly for strong conflict on BOTH title AND author!
  if (titleSim < 45) {
    if (cit.doi && looksTitlelessOrStub(cit) && authorAgrees && yearAgrees) {
      const metadata = buildMeta();
      return {
        citation: cit,
        status: isRetracted ? 'RETRACTED' : 'VERIFIED',
        doiOnlyVerified: true,
        titleSimilarity: titleSim,
        claimAlignment: null,
        alignmentMethod: null,
        alignmentBasis: null,
        issues: isRetracted
          ? ['CRITICAL: This work is officially flagged as RETRACTED in scholarly registries (Crossref / OpenAlex).']
          : ['Verified by DOI only (title was not printed or could not be parsed from the citation text; author and year agree).'],
        metadata,
        ...formatCitations(metadata),
      };
    }

    // Check whether the described work exists under a different DOI
    const found = cit.doi && !looksTitlelessOrStub(cit) ? await searchCrossrefByTitle(cit.title, cit.firstAuthorLast, cit.year, []) : null;
    if (found?.ok && found.data?.DOI && titleScore(cit.title, plain(found.data.title?.[0])) >= 0.85 && hasName(authorNames(found.data), cit.firstAuthorLast)) {
      const better = await verifySingleCitation({ ...cit, doi: found.data.DOI });
      if (better.status !== 'HALLUCINATED') {
        return {
          ...better,
          status: better.status === 'RETRACTED' ? 'RETRACTED' : 'MISMATCH',
          issues: [`Wrong DOI: ${cit.doi} belongs to "${officialTitle}". The work you describe is ${found.data.DOI}.`, ...better.issues],
        };
      }
    }

    const metadata = buildMeta();
    // If the citation is title-less/stub and author agrees (even if year differs) -> MISMATCH (not fabricated).
    // If a full, parseable title WAS present and <45% matches while author agrees -> MISMATCH (never silently VERIFIED!).
    if (authorAgrees) {
      return {
        citation: cit,
        status: isRetracted ? 'RETRACTED' : 'MISMATCH',
        titleSimilarity: titleSim,
        claimAlignment: null,
        alignmentMethod: null,
        alignmentBasis: null,
        issues: isRetracted
          ? ['CRITICAL: This work is officially flagged as RETRACTED in scholarly registries (Crossref / OpenAlex).']
          : !yearAgrees
          ? [`Publication year mismatch: cited as ${cit.year}, official registry records ${officialYear} (and title overlap is ${titleSim}%).`]
          : [`Conflicting title: cited "${cit.title}" (${titleSim}% overlap) differs from registry title "${officialTitle}", though author matches.`],
        metadata,
        ...formatCitations(metadata),
      };
    }

    // No printed title: nothing was "invented"; the DOI in the reference simply leads somewhere else.
    if (cit.titleless) {
      return {
        citation: cit,
        status: 'MISMATCH',
        titleSimilarity: 0,
        claimAlignment: null,
        alignmentMethod: null,
        alignmentBasis: null,
        issues: [`The DOI leads to a different work ("${officialTitle}") and the author or year does not match. Check the DOI.`],
        metadata,
        apa7: '',
        mla9: '',
        bibtex: '',
      };
    }

    // Strong conflict: BOTH title (<45%) AND author disagree on the resolved DOI!
    return {
      citation: cit,
      status: 'HALLUCINATED',
      titleSimilarity: titleSim,
      claimAlignment: null,
      alignmentMethod: null,
      alignmentBasis: null,
      issues: [
        `Strong DOI/record conflict: registry resolves to an unrelated work ("${officialTitle}", ${titleSim}% title overlap) and author/year do not match.`,
        'Common LLM hallucination pattern: real DOI attached to a fabricated title and author. Excluded from verified exports.',
      ],
      metadata,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  const issues: string[] = [];
  if (isRetracted) {
    issues.push('CRITICAL: This work is officially flagged as RETRACTED in scholarly registries (Crossref / OpenAlex).');
  }

  if (cit.doi && doiConfirmed404ByRegistrars && resolvedDoi.toLowerCase() !== cit.doi.toLowerCase()) {
    issues.push(`DOI mismatch: the cited DOI (${cit.doi}) returned 404 at Crossref and DataCite${resolvedDoi ? `; the work found by title has ${resolvedDoi}` : ''}.`);
  }

  if (doiSwapped && !doiConfirmed404ByRegistrars) {
    issues.push(`DOI differs: cited ${cit.doi}, but the record found by title has ${resolvedDoi}. The cited DOI was not confirmed.`);
  }

  if (reposted) {
    issues.push(`This DOI is a later re-posting (dated ${issuedYear(cr)}), not the original publication. Cite the original.`);
  }

  if (!yearAgrees) {
    issues.push(`Publication year mismatch: cited as ${cit.year}, official registry records ${officialYear}.`);
  }

  if (cit.firstAuthorLast && officialAuthors.length && !authorAgrees) {
    issues.push(
      `Author mismatch: cited "${cit.firstAuthorLast}", official authors start with "${officialAuthors.slice(0, 2).join(', ')}".`
    );
  }

  // Listed authors (including the first if not already flagged above, and the last) must all be on the record.
  const everyAuthor = [...crAuthors, ...oaAuthors];
  if (everyAuthor.length) {
    const startIdx = cit.firstAuthorLast && !authorAgrees ? 1 : 0;
    const unknown = listedSurnames(cit.authors)
      .slice(startIdx)
      .filter((n) => !hasName(everyAuthor, n.split(/\s+/).pop() || n))
      // A record that spells a name in another script (Cyrillic, Arabic, CJK) cannot be compared with a Latin spelling.
      .filter(() => !everyAuthor.some((a) => /[^\P{L}\p{Script=Latin}]/u.test(a)));
    if (unknown.length) issues.push(`Author not on the record: ${unknown.slice(0, 3).join(', ')}.`);
  }

  const citedVolume = cit.raw.match(/,\s*(\d{1,4})\s*\(\d{1,4}(?:[-–]\d+)?\)\s*[,:.]/)?.[1] || cit.raw.match(/\bvol\.\s*(\d{1,4})\b/i)?.[1];
  if (citedVolume && cr?.volume && /^\d+$/.test(cr.volume) && parseInt(cr.volume, 10) !== parseInt(citedVolume, 10)) {
    issues.push(`Volume mismatch: cited ${citedVolume}, registry records ${cr.volume}.`);
  }

  // Balanced title conflict rule: tolerate omitted subtitles, diacritics, publisher suffixes, and benign stopwords,
  // while still catching substituted/invented content words and low overall token overlap (<70%).
  const extra = extraTitleWords(cit.title, fullTitle).filter((w) => !BENIGN_STOPWORDS.has(w));
  const citedWords = new Set(normalizeTitle(cit.title).split(' '));
  const dropped = normalizeTitle(officialTitle.split(/[:?]/)[0]).split(' ').filter((w) => ['not', 'no', 'never', 'without'].includes(w) && !citedWords.has(w));
  if (dropped.length && titleSim >= 50 && !looksTitlelessOrStub(cit)) {
    issues.push(`Title wording differs: the official title contains "${dropped[0]}", the cited one does not: "${fullTitle}".`);
  }
  if (extra.length) {
    issues.push(`Title wording differs: "${extra.slice(0, 4).join(', ')}" is not in the official title "${fullTitle}".`);
  } else if (titleSim < 70) {
    issues.push(`Partial title discrepancy (${titleSim}% token overlap with official title).`);
  }

  let claimAlignment: number | null = null;
  let alignmentMethod: 'onnx-minilm' | 'lexical-cosine' | null = null;
  let alignmentBasis: 'abstract' | 'title-only' | null = null;
  let claimNli: NliScores | null = null;
  if (cit.claimSentence && (abstractAvailable || officialTitle)) {
    const scored = await scoreClaimAlignment(cit.claimSentence, officialTitle, abstract);
    claimAlignment = scored.score;
    alignmentMethod = scored.method;
    alignmentBasis = abstractAvailable ? 'abstract' : 'title-only';
    if (abstractAvailable) claimNli = await scoreClaimNli(cit.claimSentence, officialTitle, abstract);
  }

  let status: VerificationStatus = 'VERIFIED';
  if (isRetracted) status = 'RETRACTED';
  else if (issues.length > 0) status = 'MISMATCH';
  // Added after the status is decided: an unanswered notice query is a caveat, not a conflict.
  if (notice === null) issues.push('Retraction notices could not be checked (service limit or error). Retry before relying on this.');

  const metadata = buildMeta();

  const formatted = formatCitations(metadata);

  return {
    citation: cit,
    status,
    titleSimilarity: titleSim,
    claimAlignment,
    alignmentMethod,
    alignmentBasis,
    claimNli,
    issues,
    metadata,
    ...formatted,
  };
}
