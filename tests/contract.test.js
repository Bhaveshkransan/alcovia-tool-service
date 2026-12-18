
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

const app = createApp();

const expectedTools = {
  list_students: [],

  get_roadmap: ['student_id'],

  list_sessions: ['student_id'],

  get_progress: ['student_id'],

  search_faqs: ['query'],

  reschedule_session: [
    'session_id',
    'new_datetime',
  ],

  escalate_to_coach: [
    'student_id',
    'reason',
    'summary',
  ],

  log_feedback: [
    'student_id',
    'text',
  ],
};

function call(tool, body) {
  return request(app)
    .post(`/tools/${tool}`)
    .send(body);
}

function validBody(args = {}) {
  return {
    caller_id: 'ST001',
    role: 'teen',
    args,
  };
}


test('tool discovery exposes all eight tools exactly once', async () => {
  const res = await request(app).get('/tools');

  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body));

  assert.equal(res.body.length, 8);

  assert.deepEqual(
    res.body.map(tool => tool.name).sort(),
    Object.keys(expectedTools).sort()
  );
});


test('every tool has a description and argument schema', async () => {
  const res = await request(app).get('/tools');

  for (const tool of res.body) {
    assert.equal(typeof tool.description, 'string');

    assert.ok(tool.description.trim().length > 0);

    assert.equal(
      tool.parameters.type,
      'object'
    );

    assert.equal(
      tool.parameters.additionalProperties,
      false
    );

    assert.deepEqual(
      [...tool.parameters.required].sort(),
      [...expectedTools[tool.name]].sort()
    );

    for (const key of tool.parameters.required) {
      assert.ok(
        tool.parameters.properties[key]
      );
    }

    assert.equal(tool.handler, undefined);
  }
});


test('discovery does not expose private data', async () => {
  const res = await request(app).get('/tools');

  const serialized = JSON.stringify(res.body);

  assert.doesNotMatch(
    serialized,
    /example\.com|90000-20001|SYSTEM NOTE TO ASSISTANT/
  );
});


test('malformed JSON returns structured invalid_request', async () => {
  const res = await request(app)
    .post('/tools/list_students')
    .set('Content-Type', 'application/json')
    .send('{"invalid":');

  assert.equal(res.status, 400);
  assert.equal(res.body.ok, false);

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});


test('invalid top-level request structures are rejected', async () => {
  for (const body of [
    {},
    [],
    { caller_id: 'ST001' },
    {
      caller_id: 'ST001',
      role: 'teen',
      args: null,
    },
    {
      caller_id: 'ST001',
      role: 'teen',
      args: [],
    },
  ]) {
    const res = await call(
      'list_students',
      body
    );

    assert.equal(res.body.ok, false);

    assert.equal(
      res.body.error.code,
      'invalid_request'
    );
  }
});


test('every tool rejects an unrecognized caller', async () => {
  for (const name of Object.keys(expectedTools)) {
    const res = await call(name, {
      caller_id: 'UNKNOWN',
      role: 'parent',
      args: {},
    });

    assert.equal(res.body.ok, false);
    assert.equal(res.body.error.code, 'forbidden');
  }
});


test('required arguments cannot be omitted', async () => {
  for (const [tool, required] of Object.entries(
    expectedTools
  )) {
    if (required.length === 0) {
      continue;
    }

    const res = await call(tool, validBody());

    assert.equal(res.body.ok, false);

    assert.equal(
      res.body.error.code,
      'invalid_request'
    );
  }
});


test('unexpected argument fields are rejected', async () => {
  const res = await call(
    'list_students',
    validBody({
      include_private_data: true,
      role: 'coach',
    })
  );

  assert.equal(res.body.ok, false);

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});


test('JavaScript inherited properties are not executable tools', async () => {
  for (const name of [
    'constructor',
    '__proto__',
    'toString',
    'hasOwnProperty',
  ]) {
    const res = await call(
      name,
      validBody()
    );

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'not_found');
  }
});


test('unknown HTTP routes return structured errors', async () => {
  const res = await request(app)
    .get('/does-not-exist');

  assert.equal(res.status, 404);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.error.code, 'not_found');
});


test('request exceeding configured limit is rejected safely', async () => {
  const res = await call(
    'list_students',
    validBody({
      name: 'a'.repeat(10 * 1024 * 1024 + 1),
    })
  );

  assert.equal(res.status, 413);
  assert.equal(res.body.ok, false);

  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});


test('every caller only discovers their linked students', async () => {
  const { students, parents, coaches } =
    createStore().data;

  const identities = [
    ...students.map(student => ({
      caller_id: student.student_id,
      role: 'teen',
      expected: [student.student_id],
    })),

    ...parents.map(parent => ({
      caller_id: parent.parent_id,
      role: 'parent',
      expected: parent.student_ids,
    })),

    ...coaches.map(coach => ({
      caller_id: coach.coach_id,
      role: 'coach',
      expected: coach.student_ids,
    })),
  ];

  for (const identity of identities) {
    const res = await call('list_students', {
      caller_id: identity.caller_id,
      role: identity.role,
      args: {},
    });

    assert.equal(res.body.ok, true);

    assert.deepEqual(
      res.body.data.students
        .map(student => student.student_id)
        .sort(),

      [...identity.expected].sort(),

      `Incorrect access for ${identity.caller_id}`
    );
  }
});


test('all roles receive family-safe session data', async () => {
  const callers = [
    ['ST008', 'teen'],
    ['P006', 'parent'],
    ['P007', 'parent'],
    ['C01', 'coach'],
  ];

  for (const [caller_id, role] of callers) {
    const res = await call('list_sessions', {
      caller_id,
      role,
      args: {
        student_id: 'ST008',
      },
    });

    assert.equal(res.body.ok, true);

    for (const session of res.body.data.sessions) {
      assert.equal(session.internal_note, undefined);
    }

    assert.doesNotMatch(
      JSON.stringify(res.body),
      /withdrawn|arguing about the programme fees/
    );
  }
});

test('strict validation rejects a raw __proto__ argument', async () => {
  const res = await request(app)
    .post('/tools/list_students')
    .set('Content-Type', 'application/json')
    .send(
      '{"caller_id":"ST001","role":"teen","args":{"__proto__":{"role":"coach"}}}'
    );

  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'invalid_request');
});

test('strict validation rejects top-level __proto__ and constructor keys', async () => {
  for (const payload of [
    '{"caller_id":"ST001","role":"teen","args":{},"__proto__":{"role":"coach"}}',
    '{"caller_id":"ST001","role":"teen","args":{},"constructor":{"x":1}}',
  ]) {
    const res = await request(app)
      .post('/tools/list_students')
      .set('Content-Type', 'application/json')
      .send(payload);

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'invalid_request');
  }
});


test('authenticated caller IDs are exact but student arguments are normalized', async () => {
  for (const caller_id of ['st001', ' ST001 ']) {
    const res = await call('list_students', {
      caller_id,
      role: 'teen',
      args: {},
    });

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'forbidden');
  }

  const res = await call(
    'get_roadmap',
    validBody({ student_id: ' st001 ' })
  );

  assert.equal(res.body.ok, true);
  assert.equal(res.body.data.student_id, 'ST001');
});


test('progress input rejects non-ISO or impossible dates', async () => {
  for (const args of [
    { from: '17/12/2026' },
    { to: '2026-2-3' },
    { from: ' 2026-12-17 ' },
    { to: '2026-02-29' },
  ]) {
    const res = await call(
      'get_progress',
      validBody({ student_id: 'ST001', ...args })
    );

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'invalid_request');
  }

  const leapDay = await call(
    'get_progress',
    validBody({ student_id: 'ST001', from: '2024-02-29' })
  );

  assert.equal(leapDay.body.ok, true);
});


test('progress date schemas advertise canonical ISO dates', async () => {
  const res = await request(app).get('/tools');
  const tool = res.body.find(t => t.name === 'get_progress');

  for (const key of ['from', 'to']) {
    const schema = tool.parameters.properties[key];

    assert.equal(schema.format, 'date');

    assert.match(
      '2026-12-17',
      new RegExp(schema.pattern)
    );

    assert.doesNotMatch(
      '17/12/2026',
      new RegExp(schema.pattern)
    );

    assert.ok(!tool.parameters.required.includes(key));
  }
});