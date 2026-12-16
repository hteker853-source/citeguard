export interface ParsedCitation {
  id: string;
  raw: string;
  authors: string;
  firstAuthorLast: string;
  year: number | null;
  title: string;
  doi: string | null;
  claimSentence: string;
}

const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i;

function cleanDoi(raw: string | null): string | null {
  if (!raw) return null;
  return raw.replace(/[.,;)\]]+$/, '').trim();
}

/**
 * Splits manuscript into body text and reference entries, then extracts structured
 * citations and pairs each with the best matching in-text claim sentence.
 */
export function extractCitations(fullText: string): ParsedCitation[] {
  const normalized = fullText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split around "References" / "Bibliography" / "Works Cited" if present
  const refHeaderRe = /\n\s*(?:References|Bibliography|Works Cited|Kaynakça)\s*\n/i;
  const parts = normalized.split(refHeaderRe);
  const bodyText = parts.length > 1 ? parts[0] : normalized;
  const refSection = parts.length > 1 ? parts.slice(1).join('\n') : '';

  const sentences = bodyText
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  const rawEntries: string[] = [];

  if (refSection.trim()) {
    const lines = refSection
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 20);
    for (const line of lines) {
      rawEntries.push(line.replace(/^\[\d+\]\s*|\^\d+\.\s*/, '').trim());
    }
  } else {
    // Fallback: extract lines that look like bibliographic entries or contain DOIs / (YYYY)
    const lines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 25);
    for (const line of lines) {
      if (DOI_RE.test(line) || /\((19|20)\d{2}[a-z]?\)/.test(line)) {
        rawEntries.push(line.replace(/^\[\d+\]\s*/, '').trim());
      }
    }
  }

  return rawEntries.map((raw, idx) => {
    const doiMatch = raw.match(DOI_RE);
    const doi = cleanDoi(doiMatch ? doiMatch[1] : null);

    // Extract year like (2020) or , 2020.
    const yearMatch = raw.match(/\((\d{4})[a-z]?\)/) || raw.match(/\b(19\d{2}|20\d{2})\b/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

    // Extract authors (everything before "(YYYY)" or before first period if no parens)
    let authors = '';
    let rest = raw;
    const parenIdx = yearMatch && raw.indexOf(`(${yearMatch[1]}`) >= 0 ? raw.indexOf(`(${yearMatch[1]}`) : -1;
    if (parenIdx > 2) {
      authors = raw.slice(0, parenIdx).replace(/[.,\s]+$/, '').trim();
      rest = raw.slice(parenIdx + yearMatch![0].length).replace(/^[.,:\s]+/, '').trim();
    } else {
      const firstDot = raw.indexOf('.');
      if (firstDot > 2 && firstDot < 120) {
        authors = raw.slice(0, firstDot).trim();
        rest = raw.slice(firstDot + 1).trim();
      }
    }

    // Extract title: sentence up to period/question mark or before DOI/http
    const withoutUrl = rest.replace(/https?:\/\/\S+/gi, '').replace(DOI_RE, '').trim();
    const titleMatch = withoutUrl.match(/^["“]?([^."”!?]{8,220})["”]?/);
    const title = (titleMatch ? titleMatch[1] : withoutUrl.slice(0, 140)).trim();

    // First author last name for matching in-text claim sentence
    const firstAuthorLast = (authors.split(/[,&]/)[0] || '').trim().split(/\s+/).pop() || '';

    let claimSentence = '';
    if (firstAuthorLast.length >= 3) {
      const re = new RegExp(`\\b${firstAuthorLast.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      claimSentence = sentences.find((s) => re.test(s)) || '';
    }
    if (!claimSentence && title.length > 10) {
      const keyWord = title.split(/\s+/).find((w) => w.length > 6);
      if (keyWord) {
        claimSentence = sentences.find((s) => s.toLowerCase().includes(keyWord.toLowerCase())) || '';
      }
    }

    return {
      id: `cit-${idx + 1}`,
      raw,
      authors: authors || 'Unknown Author',
      firstAuthorLast,
      year,
      title: title || raw.slice(0, 90),
      doi,
      claimSentence,
    };
  });
}
