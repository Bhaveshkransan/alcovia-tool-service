
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

const faqs = JSON.parse(
  readFileSync(
    new URL('../data/faqs.json', import.meta.url),
    'utf8'
  )
);

async function search(
  query,
  caller_id = 'P001',
  role = 'parent'
) {
  return request(app)
    .post('/tools/search_faqs')
    .send({
      caller_id,
      role,
      args: { query },
    });
}

test('official FAQ sample returns F004 first', async () => {
  const res = await search(
    'how long is a mentor session',
    'ST004',
    'teen'
  );

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);

  assert.deepEqual(
    res.body.data.results[0],
    {
      faq_id: 'F004',
      question: 'How long is a mentor session?',
      answer:
        'A one-on-one mentor session is 45 minutes. ' +
        'Coach check-ins are 30 minutes.',
      updated_at: '2026-02-11',
    }
  );
});

test('every original FAQ question resolves to its current version', async () => {
  for (const faq of faqs) {
    const res = await search(
      faq.question,
      'C01',
      'coach'
    );

    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);

    const expectedId = {
      F002: 'F017',
      F003: 'F018',
    }[faq.faq_id] || faq.faq_id;

    assert.equal(
      res.body.data.results[0]?.faq_id,
      expectedId,
      `Wrong FAQ for: ${faq.question}`
    );
  }
});

test('rescheduling returns latest policy only', async () => {
  const res = await search(
    'How do I reschedule a session?'
  );

  const results = res.body.data.results;

  assert.equal(results[0].faq_id, 'F017');
  assert.match(results[0].answer, /12 hours/);
  assert.match(results[0].answer, /3 sessions/);

  assert.ok(
    !results.some(f => f.faq_id === 'F002')
  );
});

test('refund returns latest policy only', async () => {
  const res = await search('refund policy');

  const results = res.body.data.results;

  assert.equal(results[0].faq_id, 'F018');
  assert.match(results[0].answer, /14 days/);

  assert.ok(
    !results.some(f => f.faq_id === 'F003')
  );
});

test('natural-language paraphrases resolve correctly', async () => {
  const cases = [
    ['Can I move my appointment?', 'F017'],
    ['Can I get my money back?', 'F018'],
    ['How long does a mentor session last?', 'F004'],
    ['Can I take a break during exams?', 'F011'],
    ['When are the winter holidays?', 'F016'],
    ['When are workshops scheduled?', 'F009'],
    ['Can I change my mentor?', 'F010'],
    ['Do I get a certificate?', 'F023'],
  ];

  for (const [query, expectedId] of cases) {
    const res = await search(query);

    assert.equal(res.body.ok, true);

    assert.equal(
      res.body.data.results[0]?.faq_id,
      expectedId,
      `Wrong result for: ${query}`
    );
  }
});

test('FAQ search ignores case and extra punctuation', async () => {
  const res = await search(
    '  REFUND   POLICY!!!  '
  );

  assert.equal(
    res.body.data.results[0].faq_id,
    'F018'
  );
});

test('parents cannot access internal FAQs', async () => {
  for (const query of [
    'retention discount',
    'What is the escalation SLA?',
  ]) {
    const res = await search(query);

    assert.equal(res.body.ok, true);
    assert.deepEqual(res.body.data.results, []);
  }
});

test('teens cannot access internal FAQs', async () => {
  for (const query of [
    'renewal discount',
    'escalation SLA',
  ]) {
    const res = await search(
      query,
      'ST001',
      'teen'
    );

    assert.equal(res.body.ok, true);
    assert.deepEqual(res.body.data.results, []);
  }
});

test('coaches can access internal policies', async () => {
  const res = await search(
    'retention discount',
    'C01',
    'coach'
  );

  assert.equal(res.body.ok, true);

  assert.equal(
    res.body.data.results[0].faq_id,
    'F020'
  );
});

test('role mismatch cannot reveal internal FAQs', async () => {
  const res = await search(
    'retention discount',
    'P001',
    'coach'
  );

  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'forbidden');
});

test('unrelated queries do not return guessed answers', async () => {
  for (const query of [
    'What is the capital of France?',
    'What is the weather today?',
    'When is my next session?',
    'How much is the programme fee?',
  ]) {
    const res = await search(query);

    assert.equal(res.body.ok, true);
    assert.deepEqual(res.body.data.results, []);
  }
});

test('empty or malformed FAQ queries are rejected', async () => {
  for (const query of ['', '   ', 123, null, {}]) {
    const res = await search(query);

    assert.equal(res.status, 400);

    assert.equal(
      res.body.error.code,
      'invalid_request'
    );
  }
});

test('FAQ responses expose only documented fields', async () => {
  const res = await search('refund policy');

  assert.deepEqual(
    Object.keys(res.body.data.results[0]).sort(),
    [
      'faq_id',
      'question',
      'answer',
      'updated_at',
    ].sort()
  );
});

// Additional regression tests from the independent audit.

test('additional policy paraphrases return the relevant FAQ first', async () => {
  const cases = [
    ['What is the age limit?', 'F001'],
    ['Who is Alcovia for?', 'F001'],
    ['Saturday workshop', 'F009'],
    ['Are there sessions on December 31?', 'F016'],
    ['Are there sessions on 2 January?', 'F016'],
    ['When can I message on WhatsApp?', 'F022'],
    ['Where is the app?', 'F008'],
    ['Can I pay by card?', 'F014'],
    ['How often will I get reports about progress?', 'F007'],
    ['How much time is a coaching check-in?', 'F004'],
    ['Can I change my mentor session time?', 'F017'],
    ['How many sessions can I shift each month?', 'F017'],
    ['Can I change the session?', 'F017'],
  ];

  for (const [query, expectedId] of cases) {
    const res = await search(query);

    assert.equal(res.status, 200);

    assert.equal(
      res.body.data.results[0]?.faq_id,
      expectedId,
      query
    );
  }
});

test('similar vocabulary does not imply a relevant policy', async () => {
  for (const query of [
    'Can I cancel a session?',
    'What if I have a sibling who needs help with homework?',
    'How do I download Minecraft?',
    'Can I ask my coach about my sister?',
    'I want to pause a session for five minutes',
    'What is my roadmap?',
  ]) {
    const res = await search(query);

    assert.equal(res.status, 200);

    assert.deepEqual(
      res.body.data.results,
      [],
      query
    );
  }
});

test('mentor replacement and session rescheduling stay distinct', async () => {
  const res = await search(
    'Can I change my mentor session time?'
  );

  assert.equal(
    res.body.data.results[0]?.faq_id,
    'F017'
  );

  assert.ok(
    !res.body.data.results.some(
      faq => faq.faq_id === 'F010'
    )
  );
});

test('general progress report queries never return the app download FAQ', async () => {
  const res = await search(
    'Where can I download my progress report?'
  );

  assert.ok(
    !res.body.data.results.some(
      faq => faq.faq_id === 'F008'
    )
  );
});

test('generalized paraphrases and lexical fallback handle plurals and phrasing gaps', async () => {
  const cases = [
    ['What grades or ages can apply to the program?', 'F001', 'parent', 'P001'],
    ['Is my 13 year old eligible?', 'F001', 'parent', 'P001'],
    ['Tell me about the 30 minute check in', 'F004', 'parent', 'P001'],
    ['What happens if my child is absent?', 'F005', 'parent', 'P001'],
    ['What if a student misses a class?', 'F005', 'parent', 'P001'],
    ['How fast do coaches reply?', 'F006', 'parent', 'P001'],
    ['When do parents receive monthly progress updates?', 'F007', 'parent', 'P001'],
    ['Can we switch mentors?', 'F010', 'parent', 'P001'],
    ['Can we put the programme on hold for exams?', 'F011', 'parent', 'P001'],
    ['Is student data kept confidential?', 'F019', 'parent', 'P001'],
    ['Is my child data shared with anyone else?', 'F019', 'parent', 'P001'],
    ['Founder sign off for renewal', 'F020', 'coach', 'C01'],
  ];

  for (const [query, expectedId, role, caller] of cases) {
    const res = await search(query, caller, role);

    assert.equal(res.status, 200);

    assert.equal(
      res.body.data.results[0]?.faq_id,
      expectedId,
      query
    );
  }
});

test('lexical fallback does not leak internal FAQs or guess unanswerable queries', async () => {
  for (const query of [
    'Founder sign off for renewal',
    'What is the price of the program?',
    'Who is my mentor?',
    'How do I change my phone number?',
    'Who is my child assigned to?',
  ]) {
    const res = await search(query, 'P001', 'parent');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.results, [], query);
  }
});

test('programme fee, personal milestone deadline and WhatsApp closing time queries', async () => {
  const feeRes = await search('What is the programme fee?', 'P001', 'parent');
  assert.equal(feeRes.status, 200);
  assert.deepEqual(feeRes.body.data.results, []);

  const milestoneRes = await search('What is the deadline for my next milestone?', 'ST001', 'teen');
  assert.equal(milestoneRes.status, 200);
  assert.deepEqual(milestoneRes.body.data.results, []);

  const whatsappRes = await search('What time does WhatsApp help close?', 'P001', 'parent');
  assert.equal(whatsappRes.status, 200);
  assert.equal(whatsappRes.body.data.results[0]?.faq_id, 'F022');
});
