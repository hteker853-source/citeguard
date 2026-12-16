import { ParsedCitation } from './citationParser';
import { scoreClaimAlignment } from './semanticScorer';

export type VerificationStatus = 'VERIFIED' | 'MISMATCH' | 'HALLUCINATED' | 'RETRACTED';

export interface VerifiedMetadata {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  isRetracted: boolean;
  citationCount: number | null;
  abstract: string;
  source: 'Crossref + OpenAlex' | 'Crossref' | 'OpenAlex';
}

export interface VerificationResult {
  citation: ParsedCitation;
  status: VerificationStatus;
  confidence: number;
  titleSimilarity: number;
  claimAlignment: number | null;
  alignmentMethod: 'onnx-minilm' | 'lexical-cosine' | null;
  issues: string[];
  metadata: VerifiedMetadata | null;
  apa7: string;
  mla9: string;
  bibtex: string;
}

const POLITE_EMAIL = 'anonymous@example.invalid';
const CACHE_PREFIX = 'citeguard_v1_';

function getCached(key: string): any | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function setCached(key: string, val: any) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(val));
  } catch {}
}

function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeTitle(t: string): string {
  return stripDiacritics(t).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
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
    for (const pos of positions) {
      words[pos] = word;
    }
  }
  return words.filter(Boolean).join(' ').slice(0, 1400);
}

async function fetchCrossrefByDoi(doi: string): Promise<any | null> {
  const cacheKey = `cr_doi_${doi.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached;
  try {
    const res = await fetch(
      `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=${POLITE_EMAIL}`
    );
    if (!res.ok) {
      setCached(cacheKey, false);
      return null;
    }
    const data = await res.json();
    const msg = data?.message || null;
    setCached(cacheKey, msg || false);
    return msg;
  } catch {
    return null;
  }
}

async function searchCrossrefByTitle(title: string, authorLast: string): Promise<any | null> {
  const q = `${title} ${authorLast}`.trim();
  const cacheKey = `cr_q_${normalizeTitle(q).slice(0, 60)}`;
  const cached = getCached(cacheKey);
  if (cached !== null) return cached || null;
  try {
    const res = await fetch(
      `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q)}&rows=3&mailto=${POLITE_EMAIL}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const items = data?.message?.items || [];
    let best: any = null;
    let bestSim = 0;
    for (const item of items) {
      const candTitle = Array.isArray(item.title) ? item.title[0] : item.title || '';
      const sim = titleTokenJaccard(title, candTitle);
      if (sim > bestSim) {
        bestSim = sim;
        best = item;
      }
    }
    const result = bestSim >= 0.55 ? best : null;
    setCached(cacheKey, result || false);
    return result;
  } catch {
    return null;
  }
}

async function fetchOpenAlex(doi: string | null, title: string): Promise<any | null> {
  const key = doi ? `oa_doi_${doi.toLowerCase()}` : `oa_t_${normalizeTitle(title).slice(0, 60)}`;
  const cached = getCached(key);
  if (cached !== null) return cached || null;
  try {
    const url = doi
      ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?mailto=${POLITE_EMAIL}`
      : `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=3&mailto=${POLITE_EMAIL}`;
    const res = await fetch(url);
    if (!res.ok) {
      setCached(key, false);
      return null;
    }
    const data = await res.json();
    let work = doi ? data : null;
    if (!doi && Array.isArray(data?.results)) {
      let bestSim = 0;
      for (const w of data.results) {
        const sim = titleTokenJaccard(title, w.display_name || w.title || '');
        if (sim > bestSim) {
          bestSim = sim;
          work = w;
        }
      }
      if (bestSim < 0.55) work = null;
    }
    setCached(key, work || false);
    return work;
  } catch {
    return null;
  }
}

function detectCrossrefRetraction(cr: any): boolean {
  if (!cr) return false;
  const rel = cr.relation || {};
  if (rel['is-retracted-by']) return true;
  const updates = cr['update-to'] || [];
  if (Array.isArray(updates) && updates.some((u: any) => /retract/i.test(u.type || u.label || ''))) {
    return true;
  }
  const title = Array.isArray(cr.title) ? cr.title[0] : cr.title || '';
  if (/^retracted\b/i.test(title)) return true;
  return false;
}

function formatCitations(meta: VerifiedMetadata) {
  const authors = meta.authors.length ? meta.authors : ['Unknown'];
  const yr = meta.year || 'n.d.';
  const apaAuthors =
    authors.length > 3 ? `${authors.slice(0, 3).join(', ')}, & et al.` : authors.join(', ');
  const apa7 = `${apaAuthors} (${yr}). ${meta.title}. ${meta.venue ? meta.venue + '. ' : ''}https://doi.org/${meta.doi}`;

  const mlaAuthors = authors.length > 1 ? `${authors[0]}, et al.` : authors[0];
  const mla9 = `${mlaAuthors} "${meta.title}." ${meta.venue ? meta.venue + ', ' : ''}${yr}, https://doi.org/${meta.doi}.`;

  const firstLast = (authors[0].split(/\s+/).pop() || 'ref').toLowerCase().replace(/[^a-z]/g, '');
  const bibKey = `${firstLast}${meta.year || 'nd'}`;
  const bibtex = `@article{${bibKey},\n  author  = {${authors.join(' and ')}},\n  title   = {${meta.title}},\n  journal = {${meta.venue || 'Preprint / Repository'}},\n  year    = {${yr}},\n  doi     = {${meta.doi}}\n}`;

  return { apa7, mla9, bibtex };
}

export async function verifySingleCitation(cit: ParsedCitation): Promise<VerificationResult> {
  // Query Crossref & OpenAlex politely (only bibliographic metadata is sent — NEVER full manuscript!)
  let cr: any = null;
  if (cit.doi) {
    cr = await fetchCrossrefByDoi(cit.doi);
  }
  if (!cr) {
    cr = await searchCrossrefByTitle(cit.title, cit.firstAuthorLast);
  }

  const effectiveDoi = cr?.DOI || cit.doi;
  const oa = await fetchOpenAlex(effectiveDoi, cit.title);

  // If neither Crossref nor OpenAlex returned a plausible match -> HALLUCINATED
  if (!cr && !oa) {
    return {
      citation: cit,
      status: 'HALLUCINATED',
      confidence: 95,
      titleSimilarity: 0,
      claimAlignment: null,
      alignmentMethod: null,
      issues: [
        'No matching scholarly record found in Crossref (150M+ DOIs) or OpenAlex (250M+ works).',
        'High likelihood of an AI-fabricated (hallucinated) reference or invalid DOI.',
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  const officialTitle =
    (Array.isArray(cr?.title) ? cr.title[0] : cr?.title) ||
    oa?.display_name ||
    oa?.title ||
    cit.title;

  const crAuthors: string[] = Array.isArray(cr?.author)
    ? cr.author.map((a: any) => `${a.given ? a.given + ' ' : ''}${a.family || ''}`.trim()).filter(Boolean)
    : [];
  const oaAuthors: string[] = Array.isArray(oa?.authorships)
    ? oa.authorships.map((a: any) => a?.author?.display_name).filter(Boolean)
    : [];
  const officialAuthors = crAuthors.length ? crAuthors : oaAuthors;

  const crYear =
    cr?.published?.['date-parts']?.[0]?.[0] ||
    cr?.['published-print']?.['date-parts']?.[0]?.[0] ||
    cr?.['published-online']?.['date-parts']?.[0]?.[0] ||
    cr?.issued?.['date-parts']?.[0]?.[0] ||
    null;
  const officialYear: number | null = oa?.publication_year || crYear || null;

  const officialVenue =
    (Array.isArray(cr?.['container-title']) ? cr['container-title'][0] : cr?.['container-title']) ||
    oa?.primary_location?.source?.display_name ||
    '';

  const officialDoi = (cr?.DOI || (oa?.doi ? oa.doi.replace('https://doi.org/', '') : '') || cit.doi || '').trim();
  const isRetracted = Boolean(oa?.is_retracted || detectCrossrefRetraction(cr));
  const abstract = reconstructAbstract(oa?.abstract_inverted_index);

  const titleSim = Math.round(titleTokenJaccard(cit.title, officialTitle) * 100);

  // If matched by DOI or search but title is completely unrelated (< 35% similarity)
  if (titleSim < 35 && !cit.doi) {
    return {
      citation: cit,
      status: 'HALLUCINATED',
      confidence: 92,
      titleSimilarity: titleSim,
      claimAlignment: null,
      alignmentMethod: null,
      issues: [
        `Closest Crossref/OpenAlex candidate ("${officialTitle}") shares only ${titleSim}% title overlap.`,
        'Likely fabricated title or hallucinated citation.',
      ],
      metadata: null,
      apa7: '',
      mla9: '',
      bibtex: '',
    };
  }

  const issues: string[] = [];
  if (isRetracted) {
    issues.push('CRITICAL: This paper is officially flagged as RETRACTED in scholarly registries (Crossref / OpenAlex).');
  }
  if (cit.year && officialYear && Math.abs(cit.year - officialYear) > 1) {
    issues.push(`Publication year mismatch: cited as ${cit.year}, official registry records ${officialYear}.`);
  }
  if (cit.firstAuthorLast && officialAuthors.length) {
    const normCited = stripDiacritics(cit.firstAuthorLast).toLowerCase();
    const authorMatch = officialAuthors.some((a) =>
      stripDiacritics(a).toLowerCase().includes(normCited)
    );
    if (!authorMatch) {
      issues.push(
        `Author mismatch: cited "${cit.firstAuthorLast}", official authors start with "${officialAuthors.slice(0, 2).join(', ')}".`
      );
    }
  }
  if (titleSim < 70) {
    issues.push(`Title discrepancy (${titleSim}% token overlap with official record).`);
  }

  let claimAlignment: number | null = null;
  let alignmentMethod: 'onnx-minilm' | 'lexical-cosine' | null = null;
  if (cit.claimSentence && (abstract || officialTitle)) {
    const scored = await scoreClaimAlignment(cit.claimSentence, officialTitle, abstract);
    claimAlignment = scored.score;
    alignmentMethod = scored.method;
    if (abstract && claimAlignment < 28) {
      issues.push(`Low semantic alignment (${claimAlignment}%) between in-text claim and paper abstract—verify claim accuracy.`);
    }
  }

  let status: VerificationStatus = 'VERIFIED';
  if (isRetracted) status = 'RETRACTED';
  else if (issues.length > 0) status = 'MISMATCH';

  const metadata: VerifiedMetadata = {
    title: officialTitle,
    authors: officialAuthors,
    year: officialYear,
    venue: officialVenue,
    doi: officialDoi,
    url: officialDoi ? `https://doi.org/${officialDoi}` : oa?.id || '',
    isRetracted,
    citationCount: typeof oa?.cited_by_count === 'number' ? oa.cited_by_count : null,
    abstract,
    source: cr && oa ? 'Crossref + OpenAlex' : cr ? 'Crossref' : 'OpenAlex',
  };

  const formatted = formatCitations(metadata);

  return {
    citation: cit,
    status,
    confidence: status === 'VERIFIED' ? 98 : 94,
    titleSimilarity: titleSim,
    claimAlignment,
    alignmentMethod,
    issues,
    metadata,
    ...formatted,
  };
}
