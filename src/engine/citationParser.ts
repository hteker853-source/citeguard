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

const NUMBERED_RE = /^(\[\d{1,3}\]|\d{1,3}[.)])\s+/;
const AUTHOR_START_RE = /^\p{Lu}[\p{L}'’\- ]{1,40},\s*\p{Lu}/u;

/**
 * Groups the lines of a reference list into entries. PDF text arrives hard-wrapped, so a line only starts a new
 * entry when it looks like one; otherwise it continues the previous entry.
 */
export function splitReferenceEntries(section: string): string[] {
  const lines = section.split('\n').map((l) => l.trim());
  const numbered = lines.filter((l) => NUMBERED_RE.test(l)).length >= 2;
  const entries: string[] = [];
  let open = false;
  for (const line of lines) {
    if (!line) {
      open = false;
      continue;
    }
    const prev = entries[entries.length - 1] || '';
    const hasYear = /\b(19|20)\d{2}\b/.test(prev);
    const startsEntry = numbered
      ? NUMBERED_RE.test(line)
      : (AUTHOR_START_RE.test(line) && hasYear && /([.\])>]|\d)$/.test(prev)) ||
        (hasYear && /(doi\.org\/\S+|10\.\d{4,9}\/\S+)\.?>?$/i.test(prev));
    if (!open || startsEntry) entries.push(line);
    else entries[entries.length - 1] += /(doi\.org\/\S*|10\.\d{4,9}\/\S*)[/._-]$/i.test(prev) ? line : ` ${line}`;
    open = true;
  }
  return entries.map((e) => e.replace(NUMBERED_RE, '').trim()).filter((e) => e.length > 20);
}

/** Turns BibTeX entries into reference lines the citation parser understands. */
export function bibtexToReferences(bib: string): string {
  const out: string[] = [];
  for (const chunk of bib.split(/^\s*@/m).slice(1)) {
    const field = (name: string) => {
      const m = chunk.match(new RegExp(`\\b${name}\\s*=\\s*(?:\\{((?:[^{}]|\\{[^{}]*\\})*)\\}|"([^"]*)"|(\\d+))`, 'i'));
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    };
    const title = field('title');
    if (!title) continue;
    const authors = field('author').split(/\s+and\s+/i).filter(Boolean).join(', ') || 'Unknown';
    const doi = field('doi').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    out.push(`${authors} (${field('year') || 'n.d.'}). ${title.replace(/\.$/, '')}. ${field('journal') || field('booktitle')}.${doi ? ` https://doi.org/${doi}` : ''}`);
  }
  return out.length ? `References\n${out.join('\n')}` : '';
}

/**
 * Splits manuscript into body text and reference entries, then extracts structured
 * citations and pairs each with the best matching in-text claim sentence.
 */
export function extractCitations(fullText: string): ParsedCitation[] {
  const normalized = fullText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split around "References" / "Bibliography" / "Works Cited" if present
  const refHeaderRe = /(?:^|\n)\s*(?:References|Bibliography|Works Cited|Kaynakça)\s*\n/i;
  const parts = normalized.split(refHeaderRe);
  // Claims come from the text before the reference list; a bare list has no claims to check.
  const bodyText = parts.length > 1 ? parts[0] : '';
  const refSection = parts.length > 1 ? parts.slice(1).join('\n') : '';

  const sentences = bodyText
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  let rawEntries: string[] = [];

  if (refSection.trim()) {
    rawEntries = splitReferenceEntries(refSection);
  } else {
    // No heading: keep only lines that look like bibliographic entries (DOI or a parenthesised year).
    rawEntries = splitReferenceEntries(normalized).filter((l) => DOI_RE.test(l) || /\((19|20)\d{2}[a-z]?\)/.test(l));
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
    const quoted = raw.match(/["“]([^"”]{8,250}?)[,.]?["”]/);
    const titleMatch = withoutUrl.match(/^((?:\b(?:vs|cf|e\.g|i\.e|St|Dr|U\.S)\.|\d\.\d|\b\p{Lu}\.|[^.?!]){8,250})/u);
    const title = (quoted ? quoted[1] : titleMatch ? titleMatch[1] : withoutUrl.slice(0, 140)).trim();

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
