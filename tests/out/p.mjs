// tests/parser.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

// src/engine/citationParser.ts
var DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i;
function cleanDoi(raw) {
  if (!raw) return null;
  return raw.replace(/[.,;)\]]+$/, "").trim();
}
var NUMBERED_RE = /^(\[\d{1,3}\]|\d{1,3}[.)])\s+/;
var PARTICLES = "(?:(?:van|von|de|der|den|del|della|da|di|dos|du|la|le|el|al|bin|ibn|ten|ter)\\s+){0,3}";
var PERSON_START_RE = new RegExp(`^${PARTICLES}\\p{Lu}[\\p{L}'\u2019\\-]*(?:[ \\-]\\p{Lu}[\\p{L}'\u2019\\-]*){0,3}(?:,\\s*\\p{Lu}|\\s+\\p{Lu}{1,4}[,.])`, "u");
var INITIALS_START_RE = /^(?:\p{Lu}\.\s*){1,3}\p{Lu}[\p{L}'’\-]+/u;
var NAME_YEAR_START_RE = new RegExp(`^${PARTICLES}\\p{Lu}[\\p{L}&'\u2019\\-]*\\.?(?:,?\\s+(?:\\p{Lu}[\\p{L}&'\u2019\\-]*\\.?|of|and|for|the|on|&)){0,9}\\s*\\((?:19|20)\\d{2}[a-z]?[,)]`, "u");
var looksLikeStart = (line) => PERSON_START_RE.test(line) || INITIALS_START_RE.test(line) || NAME_YEAR_START_RE.test(line);
function splitReferenceEntries(section) {
  const lines = section.split("\n").map((l) => l.trim());
  const numbered = lines.filter((l) => NUMBERED_RE.test(l)).length >= 2;
  const entries = [];
  let open = false;
  for (const line of lines) {
    if (!line) {
      open = false;
      continue;
    }
    const prev = entries[entries.length - 1] || "";
    const hasYear = /\b(19|20)\d{2}\b/.test(prev);
    const complete = hasYear && /([.\])>]|\d)$/.test(prev);
    const startsEntry = numbered ? NUMBERED_RE.test(line) : complete && looksLikeStart(line) || hasYear && /(doi\.org\/\S+|10\.\d{4,9}\/\S+)\.?>?$/i.test(prev);
    if (!open || startsEntry) entries.push(line);
    else entries[entries.length - 1] += /(doi\.org\/\S*|10\.\d{4,9}\/\S*)[/._-]$/i.test(prev) ? line : ` ${line}`;
    open = true;
  }
  return entries.map((e) => e.replace(NUMBERED_RE, "").trim()).filter((e) => e.length > 20);
}
function isBibliographyLine(l) {
  if (DOI_RE.test(l)) return true;
  if (!/\b(19|20)\d{2}\b/.test(l)) return false;
  return looksLikeStart(l);
}
function surnameOf(authors) {
  let first = (authors.split(/[,&;]|\s+and\s+|\s+et al\b/)[0] || "").trim().replace(/\.$/, "");
  const vancouver = first.match(/^(.+?)\s+\p{Lu}{1,4}$/u);
  if (vancouver) first = vancouver[1];
  return first.split(/\s+/).pop() || "";
}
function parseReference(raw) {
  const noUrl = raw.replace(/https?:\/\/\S+/gi, "").replace(/\bdoi:\s*\S+/gi, "").replace(DOI_RE, "").trim();
  const parenYear = noUrl.match(/\((?:[A-Za-z]+\.?\s+)?((?:19|20)\d{2})[a-z]?(?:,[^)]*)?\)/);
  const bareYears = [...noUrl.matchAll(/(?<![\d–\-/.])((?:19|20)\d{2})(?![\d–\-/])/g)];
  const vancouverYear = noUrl.match(/\b((?:19|20)\d{2})(?:\s+[A-Z][a-z]{2}(?:\s+\d{1,2})?)?\s*[;:]/);
  const quoted = noUrl.match(/["“]([^"”]{4,300}?)[,.]?["”]/) || noUrl.match(/(?:\)|\b(?:19|20)\d{2}[a-z]?[.,]?)\s*[‘']((?:[^’']|[’'](?=\p{L})){4,300}?)[,.]?[’'](?=[\s,.]|$)/u);
  let authors = "";
  let rest = noUrl;
  let title = "";
  let year = parenYear?.[1] ?? vancouverYear?.[1] ?? bareYears[bareYears.length - 1]?.[1];
  const vancouver = noUrl.match(/^((?:[^.,;()]+ \p{Lu}{1,4})(?:, [^.,;()]+ \p{Lu}{1,4})*(?:, et al)?)\.\s+/u);
  const vancouverWins = Boolean(vancouver && (!parenYear || vancouverYear && (parenYear.index ?? 0) > vancouver[0].length));
  if (!quoted && vancouverWins && vancouver) {
    if (parenYear && vancouverYear) year = vancouverYear[1];
    authors = vancouver[1];
    rest = noUrl.slice(vancouver[0].length);
  } else if (quoted && quoted.index !== void 0) {
    authors = noUrl.slice(0, quoted.index).replace(/\((?:19|20)\d{2}[a-z]?\)\.?/, "").replace(/\b(?:19|20)\d{2}[a-z]?\.?\s*$/, "");
    title = quoted[1];
  } else if (parenYear && parenYear.index !== void 0 && parenYear.index > 2 && parenYear.index < 400 && !/\.\s+\p{Lu}[^.]*\.\s*$/u.test(noUrl.slice(0, parenYear.index).replace(/\b\p{Lu}\./gu, ""))) {
    authors = noUrl.slice(0, parenYear.index);
    rest = noUrl.slice(parenYear.index + parenYear[0].length).replace(/^[.,:\s]+/, "");
  } else {
    const end = noUrl.search(/(?<!\b\p{Lu})(?<!\bet al)\.\s+(?=[\p{Lu}\d"“])|(?<=\bet al)\.\s+(?=\p{Lu})/u);
    if (end > 2) {
      authors = noUrl.slice(0, end);
      rest = noUrl.slice(end + 1).trim();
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
  return { authors: authors.replace(/[.,\s]+$/, "").trim(), year: year ? parseInt(year, 10) : null, title: title.replace(/[,.\s]+$/, "").trim() };
}
function extractCitations(fullText) {
  const normalized = fullText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const refHeaderRe = /(?:^|\n)\s*(?:References|Bibliography|Works Cited|Kaynakça)\s*\n/i;
  const parts = normalized.split(refHeaderRe);
  const bodyText = parts.length > 1 ? parts[0] : "";
  const refSection = parts.length > 1 ? parts.slice(1).join("\n") : "";
  const prose = bodyText.split("\n").filter((l) => !(l.trim().length > 0 && l.trim().length < 90 && !/[.!?:;)]$/.test(l.trim()))).join("\n");
  const sentences = prose.replace(/\n+/g, " ").split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 15);
  let rawEntries = [];
  if (refSection.trim()) {
    rawEntries = splitReferenceEntries(refSection);
  } else {
    rawEntries = splitReferenceEntries(normalized).filter(isBibliographyLine);
  }
  return rawEntries.map((raw, idx) => {
    const doiMatch = raw.match(DOI_RE);
    const doi = cleanDoi(doiMatch ? doiMatch[1] : null);
    const { authors, year, title } = parseReference(raw);
    const firstAuthorLast = surnameOf(authors);
    let claimSentence = "";
    if (firstAuthorLast.length >= 3) {
      const re = new RegExp(`\\b${firstAuthorLast.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      claimSentence = sentences.find((s) => re.test(s)) || "";
    }
    if (!claimSentence && title.length > 10) {
      const keyWord = title.split(/\s+/).find((w) => w.length > 6);
      if (keyWord) {
        claimSentence = sentences.find((s) => s.toLowerCase().includes(keyWord.toLowerCase())) || "";
      }
    }
    return {
      id: `cit-${idx + 1}`,
      raw,
      authors: authors || "Unknown Author",
      firstAuthorLast,
      year,
      title: title || raw.slice(0, 90),
      doi,
      claimSentence
    };
  });
}

// src/engine/verifier.ts
var CACHE_TTL_MS = 1e3 * 60 * 60 * 24 * 7;
function stripDiacritics(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‐-―−]/g, "-").replace(/[‘’]/g, "'");
}
function normalizeTitle(t) {
  return stripDiacritics(t).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
var crossrefQueue = Promise.resolve();
var compact = (t) => normalizeTitle(t).replace(/ /g, "");
function extraTitleWords(cited, official) {
  if (compact(official).includes(compact(cited))) return [];
  const words = new Set(normalizeTitle(official).split(" "));
  const joined = compact(official);
  return normalizeTitle(cited).split(" ").filter((w) => w.length > 1 && !words.has(w) && !(w.length > 4 && joined.includes(w)));
}
function listedSurnames(authors) {
  const apa = [...authors.matchAll(/(\p{L}[\p{L}'’\- ]*?),\s*(?:\p{Lu}\.[\s-]*)+/gu)].map((m) => m[1].replace(/^(?:and|&)\s+/, "").trim()).filter((n) => n.length > 1 && !/^(jr|sr)$/i.test(n));
  if (apa.length > 1) return apa;
  const pieces = authors.replace(/\bet al\.?/gi, "").split(/\s*,\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  pieces.forEach((piece, i) => {
    const tokens = piece.split(/\s+/).filter((t) => !/^\p{Lu}\.?$/u.test(t) || false);
    const trailing = piece.match(/^(.+?)\s+\p{Lu}{1,3}\p{Ll}?$/u);
    const surname = trailing ? trailing[1] : tokens[tokens.length - 1];
    if (!surname) return;
    if (i === 0) out.push(trailing ? trailing[1] : piece.replace(/,$/, "").split(/\s+/).pop() || piece);
    else if (piece.split(/\s+/).length >= 2) out.push(surname);
  });
  return out;
}

// tests/parser.test.ts
var FIRST = "Keller, R. (2019). A study of the slow river bank. Journal of Water.";
for (const second of [
  "OpenAI. (2023). GPT-4 technical report.",
  "World Health Organization. (2021). Global report on ageism.",
  "van der Berg, J. (2020). Forests and the memory of fire.",
  "de Souza, M. (2018). Urban heat in coastal cities.",
  "Plato. (2008). The republic of the modern reader."
]) {
  test(`a second entry is not merged: ${second.slice(0, 24)}`, () => {
    assert.equal(extractCitations(`References
${FIRST}
${second}`).length, 2);
  });
}
var styles = [
  ["APA", "LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444."],
  ["IEEE", '[1] Y. LeCun, Y. Bengio, and G. Hinton, "Deep learning," Nature, vol. 521, no. 7553, pp. 436-444, May 2015.'],
  ["Vancouver", "LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015 May;521(7553):436-44."],
  ["Harvard", "LeCun, Y., Bengio, Y. and Hinton, G. (2015) 'Deep learning', Nature, 521(7553), pp. 436-444."],
  ["MLA", 'LeCun, Yann, et al. "Deep Learning." Nature, vol. 521, no. 7553, 2015, pp. 436-44.'],
  ["Chicago", 'LeCun, Yann, Yoshua Bengio, and Geoffrey Hinton. 2015. "Deep Learning." Nature 521 (7553): 436-44.']
];
for (const [name, ref] of styles) {
  test(`parses ${name}`, () => {
    const [c] = extractCitations(`References
${ref}`);
    assert.equal(c.title.toLowerCase(), "deep learning");
    assert.equal(c.year, 2015);
    assert.equal(c.firstAuthorLast, "LeCun");
  });
}
test("ordinary sentences with a year are never treated as references", () => {
  assert.equal(extractCitations("My patient Jane Doe visited the clinic (2020) and we planned to keep it private.").length, 0);
});
test("an added negation is reported", () => {
  assert.deepEqual(extraTitleWords("Attention is not all you need", "Attention is all you need"), ["not"]);
});
test("co-author surnames are read from every style", () => {
  assert.deepEqual(listedSurnames("LeCun, Y., Bengio, Y., & Hinton, G."), ["LeCun", "Bengio", "Hinton"]);
  assert.deepEqual(listedSurnames("Y. LeCun, Y. Bengio, and G. Hinton"), ["LeCun", "Bengio", "Hinton"]);
  assert.deepEqual(listedSurnames("LeCun Y, Bengio Y, Hinton G"), ["LeCun", "Bengio", "Hinton"]);
  assert.deepEqual(listedSurnames("LeCun, Yann, Yoshua Bengio, and Geoffrey Hinton"), ["LeCun", "Bengio", "Hinton"]);
  assert.deepEqual(listedSurnames("Kornilov, P. A., and N. P. Petrakis"), ["Kornilov", "Petrakis"]);
});
test("a heading is not glued onto the claim sentence", () => {
  const [c] = extractCitations("My short review title\nSequence models need no recurrence (Keller, 2019) and this is the claim.\n\nReferences\nKeller, R. (2019). A study of the slow river bank. Journal of Water.");
  assert.ok(c.claimSentence.startsWith("Sequence models"));
});
test("Vancouver reference with a bracketed year inside the title", () => {
  const [c] = extractCitations("References\nGilman C. Luis Harss y su coda a Los nuestros (1969). Cuadernos LIRICO 2016;15. https://doi.org/10.4000/lirico.2747.");
  assert.equal(c.year, 2016);
  assert.ok(c.title.startsWith("Luis Harss"));
});
test("non-Latin title survives normalisation", () => {
  const [c] = extractCitations("References\n\u0632\u06CC\u0646\u0647\u0645, \u0645\u0631\u0648\u0629. \u201C\u0627\u0644\u062A\u0635\u0645\u06CC\u0645 \u0627\u0644\u062A\u0641\u0627\u0639\u0644\u0649 \u06A9\u0645\u0635\u062F\u0631 \u0644\u062A\u0637\u0648\u06CC\u0631 \u0639\u0646\u0627\u0635\u0631 \u0627\u0644\u062A\u0635\u0645\u06CC\u0645 \u0627\u0644\u062F\u0627\u062E\u0644\u0649.\u201D \u0645\u062C\u0644\u0629 \u0627\u0644\u0639\u0645\u0627\u0631\u0629, vol. 5, 2020. https://doi.org/10.21608/x.2020.1");
  assert.ok(c.title.includes("\u0627\u0644\u062A\u0635\u0645\u06CC\u0645"));
});
test("Vancouver initials with a lowercase letter are not a surname", () => {
  assert.deepEqual(listedSurnames("Alekseev PS, Dmitriev AP, Kachorovskii VYu"), ["Alekseev", "Dmitriev", "Kachorovskii"]);
});
