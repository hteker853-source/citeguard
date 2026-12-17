import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCitations } from '../src/engine/citationParser';
import { extraTitleWords, listedSurnames } from '../src/engine/verifier';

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
