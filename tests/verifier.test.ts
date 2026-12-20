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
