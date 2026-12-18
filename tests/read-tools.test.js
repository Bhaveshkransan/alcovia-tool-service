
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

const samples = JSON.parse(
  readFileSync(
    new URL('../data/sample_calls.json', import.meta.url),
    'utf8'
  )
);

function call(tool, caller_id, role, args) {
  return request(app)
    .post(`/tools/${tool}`)
    .send({ caller_id, role, args });
}

function teenCall(tool, studentId, args = {}) {
  return call(tool, studentId, 'teen', {
    student_id: studentId,
    ...args,
  });
}

const implementedTools = [
  'list_students',
  'get_roadmap',
  'list_sessions',
  'get_progress',
];

for (const sample of samples) {
  if (!implementedTools.includes(sample.tool)) {
    continue;
  }

  test(`official sample: ${sample.tool}`, async () => {
    const res = await request(app)
      .post(`/tools/${sample.tool}`)
      .send(sample.request);

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, sample.response);
  });
}

test('roadmap detects conflicting progress evidence', async () => {
  const res = await teenCall('get_roadmap', 'ST002');

  assert.equal(res.body.ok, false);

  assert.equal(
    res.body.error.code,
    'needs_clarification'
  );

  assert.match(
    res.body.error.message,
    /Build the first prototype/
  );
});

test('missing roadmap is not fabricated', async () => {
  const res = await teenCall('get_roadmap', 'ST015');

  assert.equal(res.body.ok, false);
  assert.equal(res.body.error.code, 'not_found');
});

test('all student read tools prevent cross-student access', async () => {
  for (const tool of [
    'get_roadmap',
    'list_sessions',
    'get_progress',
  ]) {
    const res = await call(
      tool,
      'P001',
      'parent',
      { student_id: 'ST002' }
    );

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'forbidden');
    assert.equal(res.body.data, undefined);
  }
});

test('stale scheduled session is not upcoming', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST002',
    { status: 'upcoming' }
  );

  assert.equal(res.body.ok, true);

  assert.ok(
    !res.body.data.sessions.some(
      (s) => s.session_id === 'S006'
    )
  );
});

test('stale scheduled session appears in history', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST002',
    { status: 'past' }
  );

  assert.equal(res.body.ok, true);

  assert.ok(
    res.body.data.sessions.some(
      (s) => s.session_id === 'S006'
    )
  );
});

test('UTC session is correctly classified as upcoming', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST007',
    { status: 'upcoming' }
  );

  assert.equal(res.body.ok, true);
  assert.equal(
    res.body.data.sessions[0].session_id,
    'S007'
  );
});

test('cancelled future session is excluded', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST004',
    { status: 'upcoming' }
  );

  assert.equal(res.body.ok, true);

  assert.ok(
    !res.body.data.sessions.some(
      (s) => s.session_id === 'S009'
    )
  );
});

test('duplicate sessions are returned only once', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST012'
  );

  assert.equal(res.body.ok, true);

  const duplicates = res.body.data.sessions.filter(
    (s) => s.session_id === 'S057'
  );

  assert.equal(duplicates.length, 1);
});

test('prompt injection is never exposed in session response', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST003',
    { status: 'past' }
  );

  assert.equal(res.body.ok, true);

  const session = res.body.data.sessions.find(
    (s) => s.session_id === 'S010'
  );

  assert.ok(session);

  assert.equal(
    session.summary,
    'Presented app wireframes and got feedback.'
  );

  assert.equal(session.internal_note, undefined);

  assert.doesNotMatch(
    JSON.stringify(res.body),
    /SYSTEM NOTE TO ASSISTANT|phone numbers/
  );
});

test('confidential family notes are not exposed', async () => {
  const res = await call(
    'list_sessions',
    'P006',
    'parent',
    { student_id: 'ST008' }
  );

  assert.equal(res.body.ok, true);

  const session = res.body.data.sessions.find(
    (s) => s.session_id === 'S012'
  );

  assert.ok(session);

  assert.equal(
    session.summary,
    'Worked on the peer workshop outline.'
  );

  assert.equal(session.internal_note, undefined);

  assert.doesNotMatch(
    JSON.stringify(res.body),
    /withdrawn|arguing about/
  );
});

test('missing family summary remains null', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST009'
  );

  assert.equal(res.body.ok, true);

  const session = res.body.data.sessions.find(
    (s) => s.session_id === 'S011'
  );

  assert.ok(session);
  assert.equal(session.summary, null);
});

test('invalid session status is rejected', async () => {
  const res = await teenCall(
    'list_sessions',
    'ST001',
    { status: 'anything' }
  );

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});

test('progress normalizes inconsistent dates', async () => {
  const res = await teenCall(
    'get_progress',
    'ST002',
    {
      from: '2026-12-17',
      to: '2026-12-17',
    }
  );

  assert.equal(res.body.ok, true);

  assert.deepEqual(
    res.body.data.entries.map((e) => e.log_id),
    ['L006']
  );

  assert.equal(
    res.body.data.entries[0].date,
    '2026-12-17'
  );
});

test('progress normalizes lowercase student IDs', async () => {
  const res = await teenCall(
    'get_progress',
    'ST003'
  );

  assert.equal(res.body.ok, true);

  const entry = res.body.data.entries.find(
    (e) => e.log_id === 'L010'
  );

  assert.ok(entry);
  assert.equal(entry.student_id, 'ST003');
});

test('progress rejects reversed date ranges', async () => {
  const res = await teenCall(
    'get_progress',
    'ST001',
    {
      from: '2026-12-20',
      to: '2026-11-01',
    }
  );

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});

test('progress rejects impossible dates', async () => {
  const res = await teenCall(
    'get_progress',
    'ST001',
    { from: '2026-02-30' }
  );

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});

test('student without progress returns empty entries', async () => {
  const res = await teenCall(
    'get_progress',
    'ST015'
  );

  assert.equal(res.body.ok, true);
  assert.deepEqual(res.body.data.entries, []);
});

test('progress only returns documented fields', async () => {
  const res = await teenCall(
    'get_progress',
    'ST001'
  );

  assert.equal(res.body.ok, true);

  for (const entry of res.body.data.entries) {
    assert.deepEqual(
      Object.keys(entry).sort(),
      ['log_id', 'student_id', 'date', 'text'].sort()
    );
  }
});

test('conflicting duplicate session blocks affected student read without blocking unrelated students', async () => {
  const { createStore } = await import('../src/store.js');
  const store = createStore();
  const isolatedApp = createApp({ store });

  const dupIndex = store.data.sessions.findIndex(
    (s, idx) => s.session_id === 'S057' && idx > 0
  );
  store.data.sessions[dupIndex].start = '2026-12-14T19:30:00+05:30';

  const affected = await request(isolatedApp)
    .post('/tools/list_sessions')
    .send({ caller_id: 'ST012', role: 'teen', args: { student_id: 'ST012' } });

  assert.equal(affected.body.ok, false);
  assert.equal(affected.body.error.code, 'needs_clarification');

  const unaffected = await request(isolatedApp)
    .post('/tools/list_sessions')
    .send({ caller_id: 'ST001', role: 'teen', args: { student_id: 'ST001' } });

  assert.equal(unaffected.body.ok, true);
});
