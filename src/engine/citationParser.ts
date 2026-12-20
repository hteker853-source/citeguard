export interface ParsedCitation {
  id: string;
  raw: string;
  authors: string;
  firstAuthorLast: string;
  year: number | null;
  title: string;
  doi: string | null;
  claimSentence: string;
  /** The reference prints no title (physics and chemistry styles). */
  titleless?: boolean;
}

const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:<>#A-Za-z0-9]+)/i;
const ARXIV_ID_RE = /\b(?:arxiv(?:\.org\/(?:abs|pdf)\/|[:\s]+))(\d{4}\.\d{4,5})(?:v\d+)?\b/i;

function cleanDoi(raw: string | null): string | null {
  if (!raw) return null;
  let doi = raw.replace(/[.,;:\]]+$/, '');
  // Drop a closing bracket only when it closes something outside the DOI: "(doi:10.x/y)" or "<https://doi.org/10.x/y>".
  for (const [open, close] of [['(', ')'], ['<', '>']]) {
    while (doi.endsWith(close) && doi.split(close).length > doi.split(open).length) doi = doi.slice(0, -1).replace(/[.,;:]+$/, '');
  }
  return doi.trim();
}

const NUMBERED_RE = /^(\[\d{1,3}\]|\d{1,3}[.)]|\d{1,3}(?=\s+\p{Lu}))\s+/u;
const PARTICLES = '(?:(?:van|von|de|der|den|del|della|da|di|dos|du|la|le|el|al|bin|ibn|ten|ter)\\s+){0,3}';
// "Smith, J." · "van der Berg, J." · Vancouver "Smith JA, ..." · Chicago/MLA "Smith, John."
const PERSON_START_RE = new RegExp(`^${PARTICLES}\\p{Lu}[\\p{L}'’\\-]*(?:[ \\-]\\p{Lu}[\\p{L}'’\\-]*){0,3}(?:,\\s*\\p{Lu}|\\s+\\p{Lu}{1,4}[,.])`, 'u');
// IEEE "A. B. Smith" · BibTeX/ACL full names "Gaurav Arora, Shreya Jain," or "Thomas G. Dietterich."
const INITIALS_START_RE = /^(?:\p{Lu}\.\s*){1,3}\p{Lu}[\p{L}'’\-]+/u;
const FULLNAME_START_RE = new RegExp(`^${PARTICLES}\\p{Lu}[\\p{L}'’\\-]{1,24}\\s+(?:\\p{Lu}\\.\\s+)?${PARTICLES}\\p{Lu}[\\p{L}'’\\-]{1,24}(?:,|\\s+and\\s+|\\.)`, 'u');
// Organisations / author-year prefixes: "OpenAI. (2023)", "Dhuliawala et al. (2024)", "Bhardwaj et al. [2024]"
const NAME_YEAR_START_RE = new RegExp(`^${PARTICLES}\\p{Lu}[\\p{L}&'’\\-]*\\.?(?:,?\\s+(?:\\p{Lu}[\\p{L}&'’\\-]*\\.?|of|and|for|the|on|&|et|al\\.?)){0,9}\\s*[\\[(](?:19|20)\\d{2}[a-z]?[,\\])]`, 'u');

const looksLikeStart = (line: string) =>
  PERSON_START_RE.test(line) || INITIALS_START_RE.test(line) || FULLNAME_START_RE.test(line) || NAME_YEAR_START_RE.test(line);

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
    const complete = hasYear && /([.\])>]|\d)$/.test(prev);
    const startsEntry = numbered
      ? NUMBERED_RE.test(line)
      : (complete && looksLikeStart(line)) || (hasYear && /(doi\.org\/\S+|10\.\d{4,9}\/\S+)\.?>?$/i.test(prev))
        // An entry that ends in a web address is finished too ("… (2020). Title. https://www.who.int/x").
        || (/(?:https?:\/\/|www\.)\S+[^\s_-]>?$/i.test(prev) && looksLikeStart(line));
    if (!open || startsEntry) entries.push(line);
    else entries[entries.length - 1] += /(doi\.org\/\S*|10\.\d{4,9}\/\S*)[/._-]$/i.test(prev) ? line : ` ${line}`;
    open = true;
  }
  return entries.map((e) => e.replace(NUMBERED_RE, '').trim()).filter((e) => e.length > 20);
}

/**
 * Without a "References" heading only lines shaped like a bibliography entry are used, so that ordinary sentences
 * which merely mention a year are never sent to a registry.
 */
function isBibliographyLine(l: string): boolean {
  if (DOI_RE.test(l)) return true;
  if (!/\b(19|20)\d{2}\b/.test(l)) return false;
  return looksLikeStart(l);
}

/** Surname of the first author for "Smith, J.", "J. Smith", "Smith JA", "Smith H-C", "Smith P K", "John Smith" and organisation names. */
function surnameOf(authors: string): string {
  let first = (authors.split(/[,&;]|\s+and\s+|\s+et al\b/i)[0] || '').trim().replace(/\.$/, '');
  // Strip trailing Vancouver/hyphenated/spaced initials: "Flemming H-C", "Ghosh P K", "Smith JA", "Smith VYu"
  const vancouver = first.match(/^(.+?)\s+(?:\p{Lu}(?:[-.]?\p{Lu}){1,3}\p{Ll}?|\p{Lu}|\p{Lu}\s+\p{Lu}(?:\s+\p{Lu})?)$/u);
  if (vancouver && vancouver[1].length >= 2) first = vancouver[1].trim();
  // Strip trailing 4-digit year if glued into author block
  first = first.replace(/\s+(?:19|20)\d{2}[a-z]?$/, '').trim();
  const toks = first.split(/\s+/).filter((t) => !/^(?:\p{Lu}\.?|[\p{Lu}][-]\p{Lu})$/u.test(t));
  return toks.pop() || first.split(/\s+/).pop() || '';
}

/** Splits one reference into authors, year and title for APA, MLA, IEEE, Vancouver, Harvard and Chicago shapes. */
/** PMC-style lists glue initials to the surname ("BohmD", "LeeJ YoonW KimS"). Re-space them so the usual parsers apply. */
export function unglueInitials(s: string): string {
  const tokens = s.trim().split(/\s+/);
  const out: { sur: string; ini: string }[] = [];
  let i = 0;
  for (; i < tokens.length; i++) {
    const g = tokens[i].match(/^(\p{Lu}[\p{L}'’\-]*\p{Ll})(\p{Lu}{1,3})[.,;]?$/u);
    if (g) { out.push({ sur: g[1], ini: g[2] }); continue; }
    if (out.length && /^\p{Lu}\.?$/u.test(tokens[i]) && tokens[i + 1] && /^(?:\p{Lu}[\p{L}'’\-]*\p{Ll}\p{Lu}{1,3}|\.|\(|\p{Lu})/u.test(tokens[i + 1])) { out[out.length - 1].ini += tokens[i][0]; continue; }
    if (out.length && tokens[i] === '.') continue;
    break;
  }
  if (!out.length) return s;
  const rest = tokens.slice(i).join(' ').replace(/^[.\s]+/, '');
  return out.map(a => `${a.sur} ${a.ini}`).join(', ') + '. ' + rest;
}

export function parseReference(raw0: string): { authors: string; year: number | null; title: string } {
  // Strip leading reference number (with or without dot/bracket, e.g. "[14] ", "14. ", "14 X. Zhu")
  let cleaned = raw0.trim().replace(/^(?:\[\d{1,3}\]|\d{1,3}[.)]?)\s+(?=\p{Lu})/u, '');
  // Strip arXiv/natbib repeated author-year citation label prefix: "Kakutani (1948) Kakutani, S. (1948)." or "Bhardwaj et al. [2024] Rishabh Bhardwaj..."
  const dupLabel = cleaned.match(/^[\p{L}'’\- ]{2,40}(?:\s+et al\.?)?\s*[\[(](?:19|20)\d{2}[a-z]?[\])]\s+(?=[\p{L}'’\-]{2,})/u);
  if (dupLabel) {
    const after = cleaned.slice(dupLabel[0].length);
    const firstWord = dupLabel[0].trim().split(/[\s,([]/)[0].toLowerCase();
    if (firstWord.length >= 2 && (after.toLowerCase().startsWith(firstWord) || after.toLowerCase().slice(0, 60).includes(firstWord))) {
      cleaned = after;
    }
  }
  const raw = unglueInitials(cleaned.replace(/<\/?(?:i|b|em|strong|sub|sup)>/gi, '').replace(/(\p{Ll})(?=\p{Lu}\.)/gu, '$1 '));
  // Remove URLs, DOIs, and arXiv IDs (e.g. arXiv:2008.12345 whose YYMM looks like year 2008!) before year/title parsing
  const noUrl = raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bdoi:\s*\S+/gi, '')
    .replace(/\barxiv\s*(?:preprint\s*)?[:\s]+\d{4}\.\d{4,5}(?:v\d+)?\b/gi, '')
    .replace(DOI_RE, '')
    .replace(/[([]?\s*(?:last\s+)?(?:accessed|retrieved|visited|cited)\s*(?:on\s+)?:?\s*(?:\d{1,2}[ ./-])?(?:\p{L}+\.?\s+)?(?:\d{1,2},?\s+)?(?:19|20)\d{2}[)\]]?/giu, '')
    .trim();
  const parenYear = noUrl.match(/\((?:[A-Za-z]+\.?\s+)?((?:19|20)\d{2})[a-z]?(?:,[^)]*)?\)/);
  // Ignore 4-digit page numbers (pp. 2008-2016) or volume/art numbers when extracting bare years
  const noPages = noUrl.replace(/\b(?:pp?\.|pages?|vol\.|no\.|art\.?\s*no\.?)\s*\d+(?:\s*[-–—]\s*\d+)?/gi, '');
  const bareYears = [...noPages.matchAll(/(?<![\d–\-/.:])((?:19|20)\d{2})(?![\d–\-/])/g)].filter(
    (m) => parseInt(m[1], 10) <= new Date().getFullYear() + 1
  );
  const vancouverYear = [...noUrl.matchAll(/\b((?:19|20)\d{2})(?:\s+[A-Z][a-z]{2}(?:\s+\d{1,2})?)?\s*[;:]/g)].pop() ?? null;

  // A quoted title (IEEE, MLA, Chicago) or a single-quoted one right after the year (Harvard) is unambiguous.
  const quoted0 = noUrl.match(/["“]([^"”]{4,300}?)[,.]?["”]/) || noUrl.match(/(?:\)|\b(?:19|20)\d{2}[a-z]?[.,]?)\s*[‘']((?:[^’']|[’'](?=\p{L})){4,300}?)[,.]?[’'](?=[\s,.]|$)/u);

  const quoted = quoted0 && quoted0.index !== undefined && /[.,)\d]$/.test(noUrl.slice(0, quoted0.index).trimEnd()) ? quoted0 : null;
  // Nature style: "Surname, A. B., Surname, C. & Surname, D. Title. Journal vol, pages (year)."
  const nature = noUrl.match(/^((?:[\p{L}'’\- ]+?, (?:\p{Lu}\.[ \-]?)+)(?:(?:,| &|, &| and) [\p{L}'’\- ]+?, (?:\p{Lu}\.[ \-]?)+)*(?: et al\.)?)\s+(?=\p{Lu})(?!\p{Lu}\.)(?![\p{L}'’\- ]+, \p{Lu}\.)(?!&)/u);
  // Comma-separated initials-first style (RSC/APS/IEEE without quotes): "X. Zhu, J. Fu, A. Wu, Title, Journal 2018."
  const commaInitials = noUrl.match(/^((?:(?:\p{Lu}\.\s*){1,3}[\p{L}'’\-]+)(?:,\s*(?:and\s+|&\s*)?(?:\p{Lu}\.\s*){1,3}[\p{L}'’\-]+)*(?:,?\s*(?:and\s+|&\s*)?et al\.?)?),\s+(?=[\p{Lu}"“])(?!(?:\p{Lu}\.\s*){1,3}[\p{L}'’\-]+[,.\s])/u);

  let authors = '';
  let rest = noUrl;
  let title = '';
  const lettered = noUrl.match(/(?<![\w/.-])((?:19|20)\d{2})[a-d](?=[.,)\]:])/);
  let year: string | undefined = parenYear?.[1] ?? vancouverYear?.[1] ?? lettered?.[1] ?? bareYears[bareYears.length - 1]?.[1];

  const vancouverRaw = noUrl.match(/^((?:[^.,;()]+ \p{Lu}{1,4})(?:, [^.,;()]+ \p{Lu}{1,4})*(?:, et al)?)\.\s+/u);
  // Guard against "Thomas G. Dietterich. Title." (single Given M. followed by Surname. Title.)
  const isMiddleInitial = Boolean(
    vancouverRaw &&
    !vancouverRaw[1].includes(',') &&
    /^\p{Lu}[\p{L}'’\-]+\s+\p{Lu}$/u.test(vancouverRaw[1].trim()) &&
    /^\p{Lu}[\p{L}'’\-]+\.\s+\p{Lu}/u.test(noUrl.slice(vancouverRaw[0].length))
  );
  const vancouver = isMiddleInitial ? null : vancouverRaw;

  // A year in brackets inside the title must not hide a Vancouver reference ("Title (1969). Journal 2016;15").
  const vancouverWins = Boolean(vancouver && (!parenYear || (vancouverYear && (parenYear.index ?? 0) > vancouver[0].length)
    // PMC style: "Authors. Title. Journal. (2023) 20:123" — the bracketed year closes the journal part.
    || (!vancouverYear && (parenYear.index ?? 0) > vancouver[0].length + 12 && /^[^.]{8,}\.\s+[^.]{3,}\.\s*$/.test(noUrl.slice(vancouver[0].length, parenYear.index).replace(/\b\p{Lu}\./gu, '')))));
  if (!quoted && vancouverWins && vancouver) {
    if (parenYear && vancouverYear) year = vancouverYear[1];
    authors = vancouver[1];
    rest = noUrl.slice(vancouver[0].length);
  } else if (!quoted && nature) {
    authors = nature[1];
    rest = noUrl.slice(nature[0].length);
  } else if (quoted && quoted.index !== undefined) {
    authors = noUrl.slice(0, quoted.index).replace(/\((?:19|20)\d{2}[a-z]?\)\.?/, '').replace(/\b(?:19|20)\d{2}[a-z]?\.?\s*$/, '');
    title = quoted[1];
  } else if (!quoted && commaInitials) {
    authors = commaInitials[1];
    rest = noUrl.slice(commaInitials[0].length);
    // Title runs until the next comma followed by journal/year or full stop
    const cm = rest.match(/^([^,]{12,260}?),\s+(?=\p{Lu}|(?:19|20)\d{2}|vol\.|pp?\.)/u);
    if (cm) title = cm[1];
  } else if (parenYear && parenYear.index !== undefined && parenYear.index > 2 && parenYear.index < 400 && !/\.\s+\p{Lu}[^.]*\.\s*$/u.test(noUrl.slice(0, parenYear.index).replace(/\b\p{Lu}\./gu, ''))) {
    authors = noUrl.slice(0, parenYear.index);
    rest = noUrl.slice(parenYear.index + parenYear[0].length).replace(/^[.,:\s]+/, '');
  } else {
    // "Authors. Title. Venue." — the author block ends at the first full stop that is not an initial.
    const end = noUrl.search(/(?<!\b\p{Lu})(?<!\bet al)\.\s+(?=[\p{Lu}\d"“])|(?<=\bet al)\.\s+(?=\p{Lu})/u);
    if (end > 2) {
      authors = noUrl.slice(0, end);
      rest = noUrl.slice(end + 1).trim();
      // Chicago author-date: "Authors. 2015. Title."
      const lead = rest.match(/^((?:19|20)\d{2})[a-z]?\.\s+/);
      if (lead) {
        year = lead[1];
        rest = rest.slice(lead[0].length);
      }
    }
  }
  if (!title) {
    const m = rest.match(/^((?:\b(?:vs|cf|e\.g|i\.e|St|Dr|U\.S)\.|\d\.\d|\b\p{Lu}\.|[^.?!]){4,300}[?!]?)/u);
    title = m ? m[1] : rest.slice(0, 140);
  }
  // Springer / BMC style: "Chaka W, Verheul AF: Title. Journal" and "Lee, B.S., Nasu, K.: Title. Journal".
  const colon = noUrl.match(/^((?:(?:(?:de|van|von|der|da|di|le|la)\s+)*\p{Lu}[\p{L}'’\-]+(?:,\s*(?:\p{Lu}\.[\s-]*)+|\s+\p{Lu}{1,4}(?![\p{L}]))(?:,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)?)+(?:,?\s*et al\.?,?)?)\s*:\s+(\p{Lu}.+)$/u);
  if (colon) {
    authors = colon[1];
    title = colon[2].split(/(?<=[\p{Ll}\d)\]]{2})[.?]\s+/u)[0];
  }
  // "Title, in: Proceedings …" — the venue is not part of the title.
  title = title.replace(/,\s*in:\s.*$/i, '').replace(/,\s+in\s+(?=(?:proc\b|proceedings|international|ieee|acm|\d{4}\s)).*$/i, '');
  // Physics and chemistry styles print no title: what is left is the author list or a proceedings label.
  if (/^(?:(?:\p{Lu}\.\s*){1,3}[\p{L}'’\-]+(?:,\s*(?:and\s+)?|\s+and\s+)){2,}/u.test(title) || /(?:,\s*(?:\p{Lu}\.\s*)+){2,}.*\bet al\b/u.test(title) || /,\s*eds?\.?$/i.test(title)) title = '';
  // Nature style: "Surname, X. et al. J. Name 9, 81–88 (2016)." Only the journal follows "et al.".
  if (/\bet al\.,?\s+(?:\p{Lu}\p{L}*\.?\s+(?:(?:of|&|and)\s+)?){1,6}\d+,\s*[A-Z]?\d+(?:\s*[–-]\s*\d+)?\s*\((?:19|20)\d{2}\)\.?\s*(?:https?:\S+)?$/u.test(raw.trim())) title = '';
  // "Surname OE (2004) Key Eng Mater 1427:264": journal and page only.
  if (/\((?:19|20)\d{2}[a-z]?\)\s+(?:\p{Lu}\p{L}*\.?\s+){1,6}\d+(?:[–-]\d+)?:\s*\d+(?:[–-]\d+)?\.?\s*(?:https?:\S+)?$/u.test(raw.trim())) title = '';
  const cleanTitle = title.replace(/,?\s*(?:19|20)\d{2}[a-z]?$/, '').replace(/[,.\s]+$/, '').trim();
  return { authors: authors.replace(/[.,\s]+$/, '').trim(), year: year ? parseInt(year, 10) : null, title: cleanTitle };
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
  const refHeaderRe = /(?:^|\n)[ \t]*(?:\d{1,2}[.)]?[ \t]*)?(?:References|Bibliography|Works Cited|Kaynakça)[ \t]*:?[ \t]*\n/i;
  const parts = normalized.split(refHeaderRe);
  // Claims come from the text before the reference list; a bare list has no claims to check.
  const bodyText = parts.length > 1 ? parts[0] : '';
  const refSection = parts.length > 1 ? parts.slice(1).join('\n') : '';

  // Short lines without closing punctuation are headings; keeping them would glue a title onto the next sentence.
  const prose = bodyText
    .split('\n')
    .filter((l) => !(l.trim().length > 0 && l.trim().length < 90 && !/[.!?:;)]$/.test(l.trim())))
    .join('\n');
  const sentences = prose
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  let rawEntries: string[] = [];

  if (refSection.trim()) {
    rawEntries = splitReferenceEntries(refSection);
  } else {
    // No heading: keep only lines that look like bibliographic entries (DOI or a parenthesised year).
    rawEntries = splitReferenceEntries(normalized).filter(isBibliographyLine);
  }

  return rawEntries.map((raw, idx) => {
    const doiMatch = raw.match(DOI_RE);
    const arxivMatch = !doiMatch ? raw.match(ARXIV_ID_RE) : null;
    const doi = cleanDoi(doiMatch ? doiMatch[1] : arxivMatch ? `10.48550/arXiv.${arxivMatch[1]}` : null);

    const { authors, year, title } = parseReference(raw);

    // First author last name, used for registry search and for finding the in-text claim sentence
    const firstAuthorLast = surnameOf(authors);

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
      titleless: !title,
      doi,
      claimSentence,
    };
  });
}
