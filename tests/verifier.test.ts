import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySingleCitation, listedSurnames, resetRegistryState } from '../src/engine/verifier';
import { extractCitations } from '../src/engine/citationParser';

function mockFetch(routes: (url: string) => { status: number; body: any }) {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    const res = routes(url);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      json: async () => res.body,
      headers: new Headers(),
    } as any;
  }) as any;
  return () => { globalThis.fetch = orig; };
}

test('verifier: ±1 year tolerance and subtitle/diacritic tolerance verify real DOI citation', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/test-1',
            title: ['Urban Microclimate Modeling: A Comprehensive Field Study'],
            author: [{ given: 'Hans-Christian', family: 'Müller' }, { given: 'Ana', family: 'García' }],
            'published-online': { 'date-parts': [[2015]] },
            'published-print': { 'date-parts': [[2016]] },
            'container-title': ['Journal of Urban Climate'],
          },
        },
      };
    }
    if (url.includes('api.crossref.org/works?filter=updates:')) {
      return { status: 200, body: { message: { items: [] } } };
    }
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nMüller H-C, Garcia A. (2015). Urban Microclimate Modeling [Online]. Journal of Urban Climate. https://doi.org/10.1000/test-1');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'VERIFIED', `Expected VERIFIED, got ${out.status}: ${out.issues.join('; ')}`);
  } finally {
    restore();
  }
});

test('verifier: >=2 year difference is flagged as MISMATCH', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/test-2',
            title: ['Quantum Error Correction Codes'],
            author: [{ given: 'Jane', family: 'Smith' }],
            published: { 'date-parts': [[2015]] },
          },
        },
      };
    }
    if (url.includes('api.crossref.org/works?filter=updates:')) {
      return { status: 200, body: { message: { items: [] } } };
    }
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nSmith, J. (2019). Quantum Error Correction Codes. https://doi.org/10.1000/test-2');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'MISMATCH');
    assert.match(out.issues[0], /year mismatch/i);
  } finally {
    restore();
  }
});

test('verifier: missing non-DOI reference is NOT_FOUND (never HALLUCINATED)', async () => {
  const restore = mockFetch(() => ({ status: 404, body: { message: { items: [] }, results: [] } }));
  try {
    const [cit] = extractCitations('References\nAnokhin, V. A. (1989). Regional Coinage Monograph of the Northern Black Sea. Kyiv: Naukova Dumka.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'NOT_FOUND');
  } finally {
    restore();
  }
});

test('verifier: explicit 404 DOI across Crossref, DataCite and OpenAlex is HALLUCINATED', async () => {
  const restore = mockFetch(() => ({ status: 404, body: { message: { items: [] }, results: [] } }));
  try {
    const [cit] = extractCitations('References\nDoe, J. (2022). Completely Invented Paper Title. https://doi.org/10.9999/fake-doi-404');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'HALLUCINATED');
  } finally {
    restore();
  }
});

test('verifier: retracted paper is flagged RETRACTED', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/ret-1',
            title: ['RETRACTED: Miracle Cure Study'],
            author: [{ given: 'A.', family: 'Badactor' }],
            published: { 'date-parts': [[2017]] },
          },
        },
      };
    }
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nBadactor, A. (2017). Miracle Cure Study. https://doi.org/10.1000/ret-1');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'RETRACTED');
  } finally {
    restore();
  }
});

test('listedSurnames ignores years and hyphenated/spaced initials', () => {
  assert.deepEqual(listedSurnames('Flemming H-C, Wingender J, 1998'), ['Flemming', 'Wingender']);
  assert.deepEqual(listedSurnames('Ghosh P K, Roy S'), ['Ghosh', 'Roy']);
});

test('verifier: title-less STEM DOI citation verifies as DOI-only (never HALLUCINATED)', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1021')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1021/ja4098765',
            title: ['High-Voltage Spinel Cathode Materials for Lithium-Ion Batteries'],
            author: [{ given: 'M.', family: 'Whittingham' }],
            published: { 'date-parts': [[2014]] },
          },
        },
      };
    }
    if (url.includes('api.crossref.org/works?filter=updates:')) {
      return { status: 200, body: { message: { items: [] } } };
    }
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nWhittingham, M. J. Am. Chem. Soc. 2014, 136, 1234. https://doi.org/10.1021/ja4098765');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'VERIFIED');
    assert.equal(out.doiOnlyVerified, true);
  } finally {
    restore();
  }
});

test('verifier: strong conflict on BOTH title and author on resolved DOI is HALLUCINATED', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/real-other',
            title: ['Marine Coral Reef Calcification Under Ocean Acidification'],
            author: [{ given: 'E.', family: 'Kowalski' }],
            published: { 'date-parts': [[2012]] },
          },
        },
      };
    }
    return { status: 404, body: { message: { items: [] } } };
  });
  try {
    const [cit] = extractCitations('References\nFaker, Z. (2023). Deep Neural Networks for Quantum Teleportation. https://doi.org/10.1000/real-other');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'HALLUCINATED');
  } finally {
    restore();
  }
});

test('verifier: full fabricated title attached to real author+year+DOI is MISMATCH (never VERIFIED)', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/real-paper',
            title: ['Atmospheric Carbon Dioxide Measurements Over Antarctica'],
            author: [{ given: 'R.', family: 'Smith' }],
            published: { 'date-parts': [[2018]] },
          },
        },
      };
    }
    return { status: 404, body: { message: { items: [] } } };
  });
  try {
    const [cit] = extractCitations('References\nSmith, R. (2018). Quantum Teleportation in Superconducting Qubits. https://doi.org/10.1000/real-paper');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'MISMATCH');
  } finally {
    restore();
  }
});

test('verifier: transient 503 across registries returns UNABLE_TO_VERIFY', async () => {
  resetRegistryState();
  const restore = mockFetch(() => ({ status: 503, body: {} }));
  try {
    const [cit] = extractCitations('References\nSmith, J. (2020). Network Resilience Test Paper. https://doi.org/10.1000/net-err');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'UNABLE_TO_VERIFY');
  } finally {
    resetRegistryState();
    restore();
  }
});

test('verifier: explicit DOI 404 at BOTH Crossref and DataCite is HALLUCINATED even when OpenAlex returns 429', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.openalex.org')) return { status: 429, body: { error: 'rate limit' } };
    return { status: 404, body: { message: { items: [] }, resultList: { result: [] } } };
  });
  try {
    const [cit] = extractCitations('References\nKaya, M. (2021). Rate Limit Handling Under OpenAlex Budget Caps. https://doi.org/10.9999/oa-429-test');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'HALLUCINATED');
    assert.match(out.issues[0], /Crossref and DataCite/i);
  } finally {
    resetRegistryState();
    restore();
  }
});

test('verifier: DOI-less citation where Crossref & Europe PMC miss and OpenAlex returns 429 returns UNABLE_TO_VERIFY (service limit)', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.openalex.org')) return { status: 429, body: { error: 'rate limit' } };
    return { status: 404, body: { message: { items: [] }, resultList: { result: [] } } };
  });
  try {
    const [cit] = extractCitations('References\nKaya, M. (2021). Rate Limit Handling Under OpenAlex Budget Caps Without Any DOI.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'UNABLE_TO_VERIFY');
    assert.match(out.issues[0], /service limit/i);
  } finally {
    resetRegistryState();
    restore();
  }
});

test('verifier: DOI-less title search succeeds via Europe PMC primary fallback even when OpenAlex returns 429', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.openalex.org')) return { status: 429, body: { error: 'rate limit' } };
    if (url.includes('ebi.ac.uk/europepmc')) {
      return {
        status: 200,
        body: {
          resultList: {
            result: [{
              title: 'CRISPR Gene Editing in Clinical Oncology Trials',
              authorString: 'Chen L, Patel R',
              pubYear: '2022',
              journalTitle: 'Clinical Genetics',
            }],
          },
        },
      };
    }
    return { status: 404, body: { message: { items: [] } } };
  });
  try {
    const [cit] = extractCitations('References\nChen, L. (2022). CRISPR Gene Editing in Clinical Oncology Trials. Clinical Genetics.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'VERIFIED');
    assert.equal(out.metadata?.source, 'Europe PMC');
  } finally {
    resetRegistryState();
    restore();
  }
});

test('verifier: HTTP 500 server error returns UNABLE_TO_VERIFY (never NOT_FOUND or HALLUCINATED)', async () => {
  resetRegistryState();
  const restore = mockFetch(() => ({ status: 500, body: { error: 'internal error' } }));
  try {
    const [cit] = extractCitations('References\nDemir, A. (2022). Distributed Registry Fault Tolerance Study.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'UNABLE_TO_VERIFY');
  } finally {
    resetRegistryState();
    restore();
  }
});

test('verifier: registry TimeoutError returns UNABLE_TO_VERIFY (never NOT_FOUND or HALLUCINATED)', async () => {
  resetRegistryState();
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => {
    const err = new Error('The operation timed out');
    err.name = 'TimeoutError';
    throw err;
  }) as any;
  try {
    const [cit] = extractCitations('References\nYilmaz, E. (2023). Timeout Safety Verification in Client Apps.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'UNABLE_TO_VERIFY');
    assert.match(out.issues[0], /timed out/i);
  } finally {
    globalThis.fetch = orig;
    resetRegistryState();
  }
});

const realWork = { DOI: '10.1000/real', title: ['Deep learning for protein structure'], author: [{ given: 'Jane', family: 'Smith' }], published: { 'date-parts': [[2015]] } };

test('verifier: an invented DOI on a real title is not Verified', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    if (url.includes('api.crossref.org/works?')) return { status: 200, body: { message: { items: [realWork] } } };
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nSmith, J. (2015). Deep learning for protein structure. https://doi.org/10.9999/invented.123');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'MISMATCH', out.issues.join('; '));
    assert.ok(out.issues.some((i) => i.startsWith('DOI mismatch')));
  } finally {
    restore();
  }
});

test('verifier: an unanswered retraction-notice query is reported, not swallowed', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 429, body: {} };
    if (url.includes('api.crossref.org/works/10.1000')) return { status: 200, body: { message: { ...realWork, DOI: '10.1000/notice-429' } } };
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nSmith, J. (2015). Deep learning for protein structure. https://doi.org/10.1000/notice-429');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'VERIFIED', out.issues.join('; '));
    assert.ok(out.issues.some((i) => i.startsWith('Retraction notices could not be checked')));
  } finally {
    restore();
  }
});

test('parser: SICI DOIs are kept whole, wrapping brackets are not', () => {
  const sici = '10.1002/(SICI)1097-4636(199805)40:2<324::AID-JBM16>3.0.CO;2-#';
  assert.equal(extractCitations(`References\nSmith, J. (1998). Porous implants in bone. https://doi.org/${sici}`)[0].doi, sici);
  assert.equal(extractCitations('References\nSmith, J. (1998). Porous implants in bone <https://doi.org/10.1000/abc>.')[0].doi, '10.1000/abc');
});

/** Crossref answers by DOI with `work`; everything else is unknown. */
function onlyCrossref(work: any, extra: (url: string) => { status: number; body: any } | null = () => null) {
  resetRegistryState();
  return mockFetch((url) => {
    const e = extra(url);
    if (e) return e;
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    if (url.includes('api.crossref.org/works/10.1000')) return { status: 200, body: { message: work } };
    return { status: 404, body: {} };
  });
}
const check = async (ref: string) => verifySingleCitation(extractCitations(`References\n${ref}`)[0]);

test('verifier: dropping a negation from the official title is a mismatch', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/neg', title: ['Vaccines do not cause autism in children'], author: [{ given: 'Jane', family: 'Smith' }], published: { 'date-parts': [[2015]] } });
  try {
    const out = await check('Smith, J. (2015). Vaccines do cause autism in children. https://doi.org/10.1000/neg');
    assert.equal(out.status, 'MISMATCH', out.issues.join('; '));
  } finally { restore(); }
});

test('verifier: the deposit date is not a publication year, and a substring is not a surname', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/dep', title: ['Coral reef recovery after bleaching'], author: [{ given: 'Ann', family: 'Williams' }], published: { 'date-parts': [[1998]] }, created: { 'date-parts': [[2005]] } });
  try {
    const year = await check('Williams, A. (2005). Coral reef recovery after bleaching. https://doi.org/10.1000/dep');
    assert.ok(year.issues.some((i) => i.startsWith('Publication year')), year.issues.join('; '));
    const name = await check('Li, A. (1998). Coral reef recovery after bleaching. https://doi.org/10.1000/dep');
    assert.ok(name.issues.some((i) => i.startsWith('Author mismatch')), name.issues.join('; '));
  } finally { restore(); }
});

test('verifier: a DOI registered at another agency is not called fabricated', async () => {
  const restore = onlyCrossref(null, (url) => url.includes('doi.org/api/handles/') ? { status: 200, body: { responseCode: 1 } } : url.includes('api.crossref.org/works/') ? { status: 404, body: {} } : url.includes('api.openalex.org') ? { status: 404, body: {} } : url.includes('europepmc') || url.includes('api.crossref.org/works?') ? { status: 200, body: {} } : null);
  try {
    const out = await check('Sato, K. (2015). A study registered with a Japanese agency. https://doi.org/10.11501/123456');
    assert.equal(out.status, 'NOT_FOUND', out.issues.join('; '));
  } finally { restore(); }
});

test('parser: a numbered "References:" heading is recognised', () => {
  assert.equal(extractCitations('Intro text.\n5. References:\nSmith, J. (2015). Coral reef recovery after bleaching. Reefs, 3(1), 1-9.').length, 1);
});

test('verifier: "Noncausal" against "Non-Causal" is not a dropped negation', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/nonc', title: ['Local Explosion Modelling by Non-Causal Process'], author: [{ given: 'Jean', family: 'Martin' }], published: { 'date-parts': [[2016]] } });
  try {
    const out = await check('Martin, J. (2016). Local Explosion Modelling by Noncausal Process. https://doi.org/10.1000/nonc');
    assert.equal(out.status, 'VERIFIED', out.issues.join('; '));
  } finally { restore(); }
});

test('parser: venue, access date, lettered year and title-less physics styles', () => {
  const ref = (t: string) => extractCitations(`References\n${t}`)[0];
  assert.equal(ref('M. Hernando, E. Gambao, A robot teleprogramming architecture, in: Proceedings 2003 IEEE/ASME Conference on Mechatronics, 2003, pp. 1113-1118.').title, 'A robot teleprogramming architecture');
  assert.equal(ref('Henderson, J.A. 2009. Modeled vegetation zones of Washington. Available from https://example.org/x (accessed 6 April 2021).').year, 2009);
  assert.equal(ref('Azuma, D.L., and Dunham, P.A. 2004a. Timber resource statistics for eastern Oregon, 1999. Resource Bulletin.').year, 2004);
  assert.equal(ref('D. Kim, G. Sandi, J. R. Croy, K. G. Gallagher, and M. M. Thackeray, <i>J. Electrochem. Soc.</i>, <b>160</b>, A31 (2013). https://doi.org/10.1149/2.049301jes').titleless, true);
  assert.equal(ref('Albrecht, S. et al. Energy Environ. Sci. 9, 81–88 (2016).').titleless, true);
  assert.equal(ref('Smith, J. et al. Deep learning for graphs. Nature 9, 81–88 (2016).').titleless, false);
});

test('verifier: one year off is accepted only on the same DOI, title and author', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/yr', title: ['Coral reef recovery after mass bleaching'], author: [{ given: 'Ann', family: 'Williams' }], published: { 'date-parts': [[2017]] } });
  try {
    const near = await check('Williams, A. (2018). Coral reef recovery after mass bleaching. https://doi.org/10.1000/yr');
    assert.equal(near.status, 'VERIFIED', near.issues.join('; '));
    const far = await check('Williams, A. (2019). Coral reef recovery after mass bleaching. https://doi.org/10.1000/yr');
    assert.equal(far.status, 'MISMATCH');
  } finally { restore(); }
});

test('verifier: no title and no DOI is unverifiable, never "not found"', async () => {
  const r = await check('S. Park, S. Kang, C. Johnson, K. Amine, and M. Thackeray, <i>Electrochem. Commun.</i>, <b>9</b>, 262 (2007).');
  assert.equal(r.status, 'UNABLE_TO_VERIFY', r.issues.join('; '));
});

test('verifier: a typographic hyphen in a record name does not switch off the co-author check', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/hy', title: ['The effect of cholecystokinin on human taenia coli'], author: [{ given: 'E.\u2010H.', family: 'Egberts' }, { given: 'A.G.', family: 'Johnson' }], published: { 'date-parts': [[2009]] } });
  try {
    const r = await check('E.-H. Egberts and A. G. Okonkwo (2009). The effect of cholecystokinin on human taenia coli. https://doi.org/10.1000/hy');
    assert.equal(r.status, 'MISMATCH');
    assert.match(r.issues.join(' '), /Okonkwo/);
  } finally { restore(); }
});

test('parser: colon-separated author list and journal-only references', () => {
  const ref = (t: string) => extractCitations(`References\n${t}`)[0];
  assert.equal(ref('Chaka W, Verheul AF, Hoepelman AI: Induction of TNF-alpha in human blood cells by the mannoprotein. Infect Immunol. 1997, 65: 272-7.').title, 'Induction of TNF-alpha in human blood cells by the mannoprotein');
  assert.equal(ref('Lee, B.S., Nasu, K.: Stationary localized modes in an anharmonic crystal model. Phys. Lett. A 167, 205 (1992)').title, 'Stationary localized modes in an anharmonic crystal model');
  assert.equal(ref('Kuzugudenli OE (2004) Key Eng Mater 1427:264 https://doi.org/10.4028/www.scientific.net/KEM.264-268.1427').titleless, true);
});

test('verifier: a title-less reference with a wrong DOI is a conflict, not a fabrication', async () => {
  const restore = onlyCrossref({ DOI: '10.1000/nqx', title: ['Tower Royal'], author: [{ given: 'A', family: 'Someone' }], published: { 'date-parts': [[2008]] } });
  try {
    const r = await check('Leydig F (1949) Zeit Wissensch Zool 1:116-116. https://doi.org/10.1000/nqx');
    assert.equal(r.status, 'MISMATCH', r.issues.join('; '));
  } finally { restore(); }
});

test('parser: an entry ending in a web address does not swallow the next one', () => {
  const list = 'References\nWorld Health Organization. (2020). Mental health atlas. https://www.who.int/publications/i/item/9789240036703\nSmith, J. (2019). Quantum error correction codes. Journal of Physics, 4(2), 1-9.\nOpenAI. (2023). GPT-4 technical report. Retrieved from https://openai.com/research/gpt-4\nDoe, A. (2021). Another study of things. Nature, 1, 2-3.';
  assert.equal(extractCitations(list).length, 4);
});

test('verifier: a two-letter surname is checked as a name, not skipped as initials', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return { status: 200, body: { message: { DOI: '10.1000/wu', title: ['Deep learning'], author: [{ given: 'Yann', family: 'LeCun' }], issued: { 'date-parts': [[2015]] } } } };
    }
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    return { status: 404, body: {} };
  });
  try {
    for (const name of ['Q. Wu', 'X. Li', 'J. Xu']) {
      const [cit] = extractCitations(`References\n[1] ${name}, "Deep learning," Nature, vol. 521, pp. 436-444, 2015, doi: 10.1000/wu.`);
      assert.equal(cit.firstAuthorLast, name.split(' ')[1]);
      const out = await verifySingleCitation(cit);
      assert.equal(out.status, 'MISMATCH', `${name}: ${out.issues.join('; ')}`);
      assert.ok(out.issues.some((i) => i.startsWith('Author mismatch')));
    }
  } finally {
    restore();
  }
});

const REPOST = { DOI: '10.1000/repost', type: 'posted-content', title: ['Attention Is All You Need'], author: [{ given: 'Ashish', family: 'Vaswani' }], issued: { 'date-parts': [[2025]] } };
const OTHER = { DOI: '10.1000/chapter', type: 'book-chapter', title: ['Is Attention All You Need?'], author: [{ given: 'Patrick', family: 'Mineault' }], issued: { 'date-parts': [[2025]] } };

function repostRegistry(url: string) {
  if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
  if (url.includes('api.crossref.org/works?query')) return { status: 200, body: { message: { items: [REPOST, OTHER] } } };
  if (url.includes('api.crossref.org/works/10.1000%2Frepost')) return { status: 200, body: { message: REPOST } };
  if (url.includes('api.openalex.org/works/https://doi.org/10.1000%2Frepost')) return { status: 200, body: { doi: 'https://doi.org/10.1000/repost', display_name: 'Attention Is All You Need', publication_year: 2017, authorships: [{ author: { display_name: 'Ashish Vaswani' } }] } };
  return { status: 404, body: {} };
}

test('verifier: a later re-posting DOI is never offered for the original publication', async () => {
  resetRegistryState();
  const restore = mockFetch(repostRegistry);
  try {
    for (const year of [' (2017).', '']) {
      const [cit] = extractCitations(`References\nVaswani, A., & Shazeer, N.${year} Attention is all you need. Advances in Neural Information Processing Systems, 30.`);
      const out = await verifySingleCitation(cit);
      assert.equal(out.status, 'UNABLE_TO_VERIFY', out.issues.join('; '));
      assert.equal(out.metadata, null);
      assert.ok(out.issues[0].includes('later re-posting'));
    }
  } finally {
    restore();
  }
});

test('verifier: citing the re-posting DOI with the original year is flagged', async () => {
  resetRegistryState();
  const restore = mockFetch(repostRegistry);
  try {
    const [cit] = extractCitations('References\nVaswani, A. (2017). Attention is all you need. https://doi.org/10.1000/repost');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'MISMATCH', out.issues.join('; '));
    assert.ok(out.issues.some((i) => i.includes('later re-posting')));
  } finally {
    restore();
  }
});

test('verifier: a later preprint by someone else with a similar title is not called a re-posting', async () => {
  resetRegistryState();
  const other = { DOI: '10.1000/other', type: 'posted-content', title: ['Financial Inclusion and Economic Growth: Does Banking Breadth Matter?'], author: [{ given: 'Ana', family: 'Ruiz' }], issued: { 'date-parts': [[2025]] } };
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    if (url.includes('api.crossref.org/works?query')) return { status: 200, body: { message: { items: [other] } } };
    return { status: 404, body: {} };
  });
  try {
    const [cit] = extractCitations('References\nBrown, L., & Davis, C. (2020). Financial inclusion and economic growth: Evidence from microfinance programs. Journal of Money, Credit and Banking, 52(3), 567-592.');
    const out = await verifySingleCitation(cit);
    assert.equal(out.status, 'MISMATCH', out.issues.join('; '));
    assert.ok(!out.issues.some((i) => i.includes('re-posting')));
  } finally {
    restore();
  }
});

test('verifier: fabricated first author on a short-titled paper is flagged, never verified', async () => {
  resetRegistryState();
  const deepLearning = {
    DOI: '10.1038/nature14539',
    title: ['Deep learning'],
    author: [{ given: 'Yann', family: 'LeCun' }, { given: 'Yoshua', family: 'Bengio' }, { given: 'Geoffrey', family: 'Hinton' }],
    issued: { 'date-parts': [[2015]] },
    volume: '521',
  };
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1038')) return { status: 200, body: { message: deepLearning } };
    if (url.includes('api.crossref.org/works?query')) return { status: 200, body: { message: { items: [deepLearning] } } };
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    return { status: 404, body: {} };
  });
  try {
    const withDoi = extractCitations('References\nNg, A., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444. https://doi.org/10.1038/nature14539')[0];
    const outDoi = await verifySingleCitation(withDoi);
    assert.equal(outDoi.status, 'MISMATCH', outDoi.issues.join('; '));
    assert.ok(outDoi.issues.some((i) => i.startsWith('Author mismatch:')), outDoi.issues.join('; '));

    const noDoi = extractCitations('References\nNg, A., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444.')[0];
    const outNoDoi = await verifySingleCitation(noDoi);
    assert.ok(outNoDoi.status === 'MISMATCH' || outNoDoi.status === 'NOT_FOUND', `expected MISMATCH or NOT_FOUND, got ${outNoDoi.status}: ${outNoDoi.issues.join('; ')}`);

    const real = extractCitations('References\nLeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444. https://doi.org/10.1038/nature14539')[0];
    const outReal = await verifySingleCitation(real);
    assert.equal(outReal.status, 'VERIFIED', outReal.issues.join('; '));
  } finally {
    restore();
  }
});

test('verifier: short co-author name does not match inside a longer name and last author is always checked', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) {
      return {
        status: 200,
        body: {
          message: {
            DOI: '10.1000/co',
            title: ['Glacier mass balance in the eastern Alps'],
            author: [
              { given: 'Anna', family: 'Berger' },
              { given: 'Oliver', family: 'Renner' },
              { given: 'Kaan', family: 'Yılmaz' },
              { given: 'Jan', family: 'van der Berg' },
            ],
            issued: { 'date-parts': [[2019]] },
          },
        },
      };
    }
    if (url.includes('api.crossref.org/works?filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    return { status: 404, body: {} };
  });
  try {
    const ref = (authors: string) => extractCitations(`References\n${authors} (2019). Glacier mass balance in the eastern Alps. https://doi.org/10.1000/co`)[0];
    // Short names "Li" (inside "Oliver") and "Ren" (inside "Renner"), including last author with and without trailing dot
    const bad1 = await verifySingleCitation(ref('Berger, A., Li, X., & Ren, S.'));
    assert.equal(bad1.status, 'MISMATCH', bad1.issues.join('; '));
    assert.ok(bad1.issues.some((i) => i.includes('Li') && i.includes('Ren')), bad1.issues.join('; '));

    const badLastNoDot = await verifySingleCitation(ref('Berger, A., Renner, O., & Ren, S'));
    assert.equal(badLastNoDot.status, 'MISMATCH', badLastNoDot.issues.join('; '));
    assert.ok(badLastNoDot.issues.some((i) => i.includes('Ren')), badLastNoDot.issues.join('; '));

    const badLastNoInitial = await verifySingleCitation(ref('Berger, A., Renner, O., & Fakename'));
    assert.equal(badLastNoInitial.status, 'MISMATCH', badLastNoInitial.issues.join('; '));
    assert.ok(badLastNoInitial.issues.some((i) => i.includes('Fakename')), badLastNoInitial.issues.join('; '));

    const good = await verifySingleCitation(ref('Berger, A., Renner, O., Yilmaz, K., & van der Berg, J.'));
    assert.equal(good.status, 'VERIFIED', good.issues.join('; '));
  } finally {
    restore();
  }
});

const SWAP = { DOI: '10.1000/real', title: ['Glacier mass balance in the eastern Alps'], author: [{ given: 'Anna', family: 'Berger' }], issued: { 'date-parts': [[2019]] }, volume: '07' };

test('verifier: a cited DOI is never silently replaced when registries fail or disagree', async () => {
  const cited = 'References\nBerger, A. (2019). Glacier mass balance in the eastern Alps. https://doi.org/10.1000/wrong';
  for (const [doiStatus, registered, expected] of [
    [429, false, 'UNABLE_TO_VERIFY'],
    [503, false, 'UNABLE_TO_VERIFY'],
    [404, true, 'MISMATCH'],
  ] as const) {
    resetRegistryState();
    const restore = mockFetch((url) => {
      if (url.includes('filter=updates:')) return { status: 200, body: { message: { items: [] } } };
      if (url.includes('api.crossref.org/works?query')) return { status: 200, body: { message: { items: [SWAP] } } };
      if (url.includes('doi.org/api/handles/')) return { status: registered ? 200 : 404, body: { responseCode: registered ? 1 : 100 } };
      if (url.includes('wrong')) return { status: url.includes('datacite') ? 404 : doiStatus, body: {} };
      return { status: 404, body: {} };
    });
    try {
      const out = await verifySingleCitation(extractCitations(cited)[0]);
      assert.equal(out.status, expected, out.issues.join('; '));
    } finally {
      restore();
    }
  }
});

test('verifier: IEEE volume mismatch is flagged while leading-zero volume and single APA author pass', async () => {
  resetRegistryState();
  const restore = mockFetch((url) => {
    if (url.includes('api.crossref.org/works/10.1000')) return { status: 200, body: { message: SWAP } };
    if (url.includes('filter=updates:')) return { status: 200, body: { message: { items: [] } } };
    return { status: 404, body: {} };
  });
  try {
    const [badVol] = extractCitations('References\n[1] A. Berger, "Glacier mass balance in the eastern Alps," J. Glaciol., vol. 999, no. 1, 2019, doi: 10.1000/real.');
    const outBad = await verifySingleCitation(badVol);
    assert.equal(outBad.status, 'MISMATCH', outBad.issues.join('; '));
    assert.ok(outBad.issues.some((i) => i.startsWith('Volume mismatch')));

    const [goodVol] = extractCitations('References\n[1] A. Berger, "Glacier mass balance in the eastern Alps," J. Glaciol., vol. 7, no. 1, 2019, doi: 10.1000/real.');
    const outGood = await verifySingleCitation(goodVol);
    assert.equal(outGood.status, 'VERIFIED', outGood.issues.join('; '));

    const [singleApa] = extractCitations('References\nBerger, A. B. (2019). Glacier mass balance in the eastern Alps. https://doi.org/10.1000/real');
    const outApa = await verifySingleCitation(singleApa);
    assert.equal(outApa.status, 'VERIFIED', outApa.issues.join('; '));
  } finally {
    restore();
  }
});
