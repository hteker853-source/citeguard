import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitReferenceEntries, extractCitations } from '../src/engine/citationParser';
import { extraTitleWords, listedSurnames, formatCitations } from '../src/engine/verifier';

const FIRST = 'Keller, R. (2019). A study of the slow river bank. Journal of Water.';
for (const second of [
  'OpenAI. (2023). GPT-4 technical report.',
  'World Health Organization. (2021). Global report on ageism.',
  'van der Berg, J. (2020). Forests and the memory of fire.',
  'de Souza, M. (2018). Urban heat in coastal cities.',
  'Plato. (2008). The republic of the modern reader.',
]) {
  test(`a second entry is not merged: ${second.slice(0, 24)}`, () => {
    assert.equal(extractCitations(`References\n${FIRST}\n${second}`).length, 2);
  });
}

const styles: [string, string][] = [
  ['APA', 'LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444.'],
  ['IEEE', '[1] Y. LeCun, Y. Bengio, and G. Hinton, "Deep learning," Nature, vol. 521, no. 7553, pp. 436-444, May 2015.'],
  ['Vancouver', 'LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015 May;521(7553):436-44.'],
  ['Harvard', "LeCun, Y., Bengio, Y. and Hinton, G. (2015) 'Deep learning', Nature, 521(7553), pp. 436-444."],
  ['MLA', 'LeCun, Yann, et al. "Deep Learning." Nature, vol. 521, no. 7553, 2015, pp. 436-44.'],
  ['Chicago', 'LeCun, Yann, Yoshua Bengio, and Geoffrey Hinton. 2015. "Deep Learning." Nature 521 (7553): 436-44.'],
];
for (const [name, ref] of styles) {
  test(`parses ${name}`, () => {
    const [c] = extractCitations(`References\n${ref}`);
    assert.equal(c.title.toLowerCase(), 'deep learning');
    assert.equal(c.year, 2015);
    assert.equal(c.firstAuthorLast, 'LeCun');
  });
}

test('ordinary sentences with a year are never treated as references', () => {
  assert.equal(extractCitations('My patient Jane Doe visited the clinic (2020) and we planned to keep it private.').length, 0);
});

test('an added negation is reported', () => {
  assert.deepEqual(extraTitleWords('Attention is not all you need', 'Attention is all you need'), ['not']);
});

test('co-author surnames are read from every style', () => {
  assert.deepEqual(listedSurnames('LeCun, Y., Bengio, Y., & Hinton, G.'), ['LeCun', 'Bengio', 'Hinton']);
  assert.deepEqual(listedSurnames('Y. LeCun, Y. Bengio, and G. Hinton'), ['LeCun', 'Bengio', 'Hinton']);
  assert.deepEqual(listedSurnames('LeCun Y, Bengio Y, Hinton G'), ['LeCun', 'Bengio', 'Hinton']);
  assert.deepEqual(listedSurnames('LeCun, Yann, Yoshua Bengio, and Geoffrey Hinton'), ['LeCun', 'Bengio', 'Hinton']);
  assert.deepEqual(listedSurnames('Kornilov, P. A., and N. P. Petrakis'), ['Kornilov', 'Petrakis']);
});

test('a heading is not glued onto the claim sentence', () => {
  const [c] = extractCitations('My short review title\nSequence models need no recurrence (Keller, 2019) and this is the claim.\n\nReferences\nKeller, R. (2019). A study of the slow river bank. Journal of Water.');
  assert.ok(c.claimSentence.startsWith('Sequence models'));
});

test('Vancouver reference with a bracketed year inside the title', () => {
  const [c] = extractCitations('References\nGilman C. Luis Harss y su coda a Los nuestros (1969). Cuadernos LIRICO 2016;15. https://doi.org/10.4000/lirico.2747.');
  assert.equal(c.year, 2016);
  assert.ok(c.title.startsWith('Luis Harss'));
});
test('non-Latin title survives normalisation', () => {
  const [c] = extractCitations('References\nزینهم, مروة. “التصمیم التفاعلى کمصدر لتطویر عناصر التصمیم الداخلى.” مجلة العمارة, vol. 5, 2020. https://doi.org/10.21608/x.2020.1');
  assert.ok(c.title.includes('التصمیم'));
});

test('Vancouver initials with a lowercase letter are not a surname', () => {
  assert.deepEqual(listedSurnames('Alekseev PS, Dmitriev AP, Kachorovskii VYu'), ['Alekseev', 'Dmitriev', 'Kachorovskii']);
});

import { parseReference } from '../src/engine/citationParser';
const real: [string, string, number, string][] = [
  ['Nature style', 'Dudgeon, D. & Strayer, D. L. Bending the curve of global freshwater biodiversity loss: what are the prospects?. Biol. Rev.100, 205–226 (2024). https://doi.org/10.1111/brv.13137', 2024, 'Bending the curve of global freshwater biodiversity loss: what are the prospects?'],
  ['Vancouver with a year inside the title', 'Hermoso V, Carvalho SB, Giakoumi S, et al. The EU Biodiversity Strategy for 2030: Opportunities and challenges. Environ Sci Policy. 2022;127:263–71.', 2022, 'The EU Biodiversity Strategy for 2030: Opportunities and challenges'],
  ['initials glued to the surname', 'BohmD. (1990). A new theory of the relationship of mind and matter. Philos Psychol. 3, 271–286.', 1990, 'A new theory of the relationship of mind and matter'],
  ['glued initials without punctuation', 'ZhaoH LuC YiC . Physical activity and sleep quality association in different populations: a meta-analysis. Int J Environ Res Public Health. (2023) 20:5', 2023, 'Physical activity and sleep quality association in different populations: a meta-analysis'],
  ['quoted word inside the title', 'Seely KD, Higgs JA, Nigh A. Utilizing the “teach-back” method to improve surgical informed consent. Patient Saf Surg. (2022) 16:12', 2022, 'Utilizing the “teach-back” method to improve surgical informed consent'],
  ['APA with many initials (regression)', 'Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention Is All You Need. Advances in Neural Information Processing Systems.', 2017, 'Attention Is All You Need'],
  ['BibTeX middle initial (Thomas G. Dietterich)', 'Thomas G. Dietterich. Approximate statistical tests for comparing supervised classification learning algorithms. Neural Computation , 10(7):1895–1923, 1998. doi: 10.1162/089976698300017197 .', 1998, 'Approximate statistical tests for comparing supervised classification learning algorithms'],
  ['natbib repeated author-year prefix', 'Kakutani (1948) Kakutani, S. (1948). On equivalence of infinite product measures. Annals of Mathematics 49, 214–224. doi:10.2307/1969123 .', 1948, 'On equivalence of infinite product measures'],
  ['arXiv YYMM ID not mistaken for year', 'Wentao Bao, Qi Yu, and Yu Kong. Uncertainty-based traffic accident anticipation with spatio-temporal relational learning. In Proceedings of the 28th ACM International Conference on Multimedia, pp. 2682–2690, 2020. arXiv:2008.01234', 2020, 'Uncertainty-based traffic accident anticipation with spatio-temporal relational learning'],
  ['bare leading ref number + comma-separated initials', '14 X. Zhu, J. Fu, F. Ding, Y. Jin, A. Wu, Angle-insensitive narrowband optical absorption based on high-Q localized resonance, Sci. Rep. 2018 , 8 , 15240.', 2018, 'Angle-insensitive narrowband optical absorption based on high-Q localized resonance'],
  ['trailing year stripped from preprint title', 'Yueying Cui, Renhao Xue, Yi Zhang, and Mukul Prasad. From errors to rules: Iterative prompt optimization for text classification, 2026. URL https://arxiv.org/abs/2607.20497 .', 2026, 'From errors to rules: Iterative prompt optimization for text classification'],
];
for (const [name, text, year, title] of real) {
  test(`real-bibliography format: ${name}`, () => {
    const p = parseReference(text);
    assert.equal(p.year, year);
    assert.equal(p.title, title);
  });
}

test('a URL ending in "/" does not swallow the next reference', () => {
  const out = splitReferenceEntries('World Health Organization. (2021). Guidance. https://www.who.int/publications/\nSmith, J. (2020). A second paper about something. Journal, 1, 2.');
  assert.equal(out.length, 2);
});

test('organisation names and name particles survive citation export', () => {
  const meta = (a: string) => ({ authors: [a], year: 2021, title: 'T', venue: '', doi: '10.1/x', url: '' }) as any;
  assert.ok(formatCitations(meta('World Health Organization')).apa7.startsWith('World Health Organization (2021)'));
  assert.ok(formatCitations(meta('Jan van der Berg')).mla9.startsWith('van der Berg, Jan.'));
});
