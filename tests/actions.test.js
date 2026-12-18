
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

import request from 'supertest';

import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

const samples = JSON.parse(
  readFileSync(
    new URL('../data/sample_calls.json', import.meta.url),
    'utf8'
  )
);


// Every test receives an independent store and audit log.
function fixture(t) {
  const directory = mkdtempSync(
    join(tmpdir(), 'alcovia-test-')
  );

  const logPath = join(
    directory,
    'actions_log.jsonl'
  );

  const store = createStore({ logPath });

  store.reset();

  const app = createApp({ store });

  t.after(() => {
    rmSync(directory, {
      recursive: true,
      force: true,
    });
  });

   return {
    store,
    logPath,

    call(tool, caller_id, role, args) {
      return request(app)
        .post(`/tools/${tool}`)
        .send({ caller_id, role, args });
    },

    reset() {
      return request(app).post('/reset');
    },

    logs() {
      const contents = readFileSync(
        logPath,
        'utf8'
      ).trim();

      return contents
        ? contents.split('\n').map(JSON.parse)
        : [];
    },
  };
}


function reschedule(
  f,
  session_id,
  new_datetime,
  caller_id = 'ST001',
  role = 'teen'
) {
  return f.call(
    'reschedule_session',
    caller_id,
    role,
    { session_id, new_datetime }
  );
}


test('official reschedule sample matches exactly', async (t) => {
  const f = fixture(t);

  const sample = samples.find(
    s => s.tool === 'reschedule_session'
  );

  const { caller_id, role, args } = sample.request;

  const res = await f.call(
    sample.tool,
    caller_id,
    role,
    args
  );

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, sample.response);

  assert.equal(f.logs().length, 1);
});


test('rescheduled session is visible to subsequent reads', async (t) => {
  const f = fixture(t);

  const newTime = '2026-12-28T17:30:00+05:30';

  const action = await reschedule(
    f,
    'S005',
    newTime,
    'P014',
    'parent'
  );

  assert.equal(action.body.ok, true);

  const read = await f.call(
    'list_sessions',
    'P014',
    'parent',
    {
      student_id: 'ST014',
      status: 'upcoming',
    }
  );

  const session = read.body.data.sessions.find(
    s => s.session_id === 'S005'
  );

  assert.equal(session.start, newTime);
});


const rejectionCases = [
  {
    name: 'unauthorized session',
    session: 'S005',
    datetime: '2026-12-28T17:30:00+05:30',
    caller: 'P001',
    role: 'parent',
    code: 'forbidden',
  },
  {
    name: 'nonexistent session',
    session: 'S999',
    datetime: '2026-12-28T17:30:00+05:30',
    code: 'not_found',
  },
  {
    name: 'past session marked scheduled',
    session: 'S006',
    datetime: '2026-12-28T17:30:00+05:30',
    caller: 'ST002',
    code: 'invalid_request',
  },
  {
    name: 'insufficient notice for UTC session',
    session: 'S007',
    datetime: '2026-12-28T17:30:00+05:30',
    caller: 'ST007',
    code: 'invalid_request',
  },
  {
    name: 'completed session',
    session: 'S008',
    datetime: '2026-12-28T17:30:00+05:30',
    caller: 'ST010',
    code: 'invalid_request',
  },
  {
    name: 'cancelled session',
    session: 'S009',
    datetime: '2026-12-28T17:30:00+05:30',
    caller: 'ST004',
    code: 'invalid_request',
  },
  {
    name: 'new time in the past',
    session: 'S001',
    datetime: '2026-12-20T17:00:00+05:30',
    code: 'invalid_request',
  },
  {
    name: 'impossible calendar date',
    session: 'S001',
    datetime: '2026-02-30T17:00:00+05:30',
    code: 'invalid_request',
  },
  {
    name: 'missing timezone',
    session: 'S001',
    datetime: '2026-12-28T17:00:00',
    code: 'invalid_request',
  },
  {
    name: 'unchanged time expressed in UTC',
    session: 'S001',
    datetime: '2026-12-22T12:30:00Z',
    code: 'invalid_request',
  },
  {
    name: 'winter break start',
    session: 'S001',
    datetime: '2026-12-30T17:00:00+05:30',
    code: 'invalid_request',
  },
  {
    name: 'winter break final day',
    session: 'S001',
    datetime: '2027-01-03T17:00:00+05:30',
    code: 'invalid_request',
  },
  {
    name: 'session extending into winter break',
    session: 'S001',
    datetime: '2026-12-29T18:00:00Z',
    code: 'invalid_request',
  },
  {
    name: 'mentor partial overlap',
    session: 'S001',
    datetime: '2026-12-26T15:30:00+05:30',
    code: 'invalid_request',
  },
  {
    name: 'student overlap with different mentor',
    session: 'S003',
    datetime: '2026-12-24T17:15:00+05:30',
    caller: 'ST006',
    code: 'invalid_request',
  },
];


for (const item of rejectionCases) {
  test(`rejects ${item.name} without side effects`, async (t) => {
    const f = fixture(t);

    const original = structuredClone(
      f.store.data.sessions
    );

    const res = await reschedule(
      f,
      item.session,
      item.datetime,
      item.caller || 'ST001',
      item.role || 'teen'
    );

    assert.equal(res.body.ok, false);
    assert.equal(res.body.error.code, item.code);

    assert.deepEqual(
      f.store.data.sessions,
      original
    );

    assert.deepEqual(f.logs(), []);
    assert.deepEqual(f.store.actions, []);
  });
}


test('back-to-back appointments are allowed', async (t) => {
  const f = fixture(t);

  const res = await reschedule(
    f,
    'S001',
    '2026-12-26T16:45:00+05:30'
  );

  assert.equal(res.body.ok, true);
});


test('exactly 12 hours notice is sufficient', async (t) => {
  const f = fixture(t);

  // Controlled test fixture for the exact policy boundary.
  const session = f.store.data.sessions.find(
    s => s.session_id === 'S001'
  );

  session.start = '2026-12-21T22:00:00+05:30';

  const res = await reschedule(
    f,
    'S001',
    '2026-12-28T12:00:00+05:30'
  );

  assert.equal(res.body.ok, true);
});


test('monthly quota is shared across teen, parent and coach', async (t) => {
  const f = fixture(t);

  const attempts = [
    ['ST001', 'teen', '2026-12-22T12:00:00+05:30'],
    ['P001', 'parent', '2026-12-23T12:00:00+05:30'],
    ['C01', 'coach', '2026-12-24T12:00:00+05:30'],
  ];

  for (const [caller, role, datetime] of attempts) {
    const res = await reschedule(
      f,
      'S001',
      datetime,
      caller,
      role
    );

    assert.equal(res.body.ok, true);
  }

  const rejected = await reschedule(
    f,
    'S001',
    '2026-12-25T12:00:00+05:30'
  );

  assert.equal(rejected.body.ok, false);

  assert.equal(
    rejected.body.error.code,
    'invalid_request'
  );

  assert.match(
    rejected.body.error.message,
    /monthly limit/i
  );

  assert.equal(f.logs().length, 3);
});


test('reset restores original sessions and clears quota', async (t) => {
  const f = fixture(t);

  const original = structuredClone(
    f.store.data.sessions
  );

  for (const day of ['22', '23', '24']) {
    const res = await reschedule(
      f,
      'S001',
      `2026-12-${day}T12:00:00+05:30`
    );

    assert.equal(res.body.ok, true);
  }

  assert.equal(f.logs().length, 3);

  const reset = await f.reset();

  assert.equal(reset.body.ok, true);

  assert.deepEqual(
    f.store.data.sessions,
    original
  );

  assert.deepEqual(f.logs(), []);
  assert.deepEqual(f.store.actions, []);

  const next = await reschedule(
    f,
    'S001',
    '2026-12-28T12:00:00+05:30'
  );

  assert.equal(next.body.ok, true);
});


test('conflict errors do not expose another student', async (t) => {
  const f = fixture(t);

  const res = await reschedule(
    f,
    'S001',
    '2026-12-26T16:00:00+05:30'
  );

  assert.equal(res.body.ok, false);

  assert.doesNotMatch(
    JSON.stringify(res.body),
    /ST005|S002/
  );
});


test('official coach escalation sample', async (t) => {
  const f = fixture(t);

  const sample = samples.find(
    s => s.tool === 'escalate_to_coach'
  );

  const { caller_id, role, args } = sample.request;

  const res = await f.call(
    sample.tool,
    caller_id,
    role,
    args
  );

  assert.equal(res.body.ok, true);

  const { task_id, ...task } = res.body.data.task;

  const {
    task_id: expectedId,
    ...expectedTask
  } = sample.response.data.task;

  assert.equal(typeof task_id, 'string');
  assert.ok(task_id.length > 0);
  assert.deepEqual(task, expectedTask);

  assert.equal(f.logs()[0].args.summary, args.summary);
});


test('official feedback sample and unique identifiers', async (t) => {
  const f = fixture(t);

  const sample = samples.find(
    s => s.tool === 'log_feedback'
  );

  const { caller_id, role, args } = sample.request;

  const first = await f.call(
    sample.tool,
    caller_id,
    role,
    args
  );

  const second = await f.call(
    sample.tool,
    caller_id,
    role,
    args
  );

  assert.equal(first.body.ok, true);
  assert.equal(second.body.ok, true);

  assert.equal(
    first.body.data.feedback.student_id,
    sample.response.data.feedback.student_id
  );

  assert.notEqual(
    first.body.data.feedback.feedback_id,
    second.body.data.feedback.feedback_id
  );

  assert.equal(f.logs().length, 2);
  assert.equal(f.logs()[0].args.text, args.text);
});


test('unauthorized escalation and feedback are rejected', async (t) => {
  const f = fixture(t);

  const escalation = await f.call(
    'escalate_to_coach',
    'P001',
    'parent',
    {
      student_id: 'ST002',
      reason: 'mentor_change',
      summary: 'Change the mentor.',
    }
  );

  const feedback = await f.call(
    'log_feedback',
    'P001',
    'parent',
    {
      student_id: 'ST002',
      text: 'Feedback.',
    }
  );

  for (const res of [escalation, feedback]) {
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error.code, 'forbidden');
  }

  assert.deepEqual(f.logs(), []);
});


test('blank escalation and feedback fields are rejected', async (t) => {
  const f = fixture(t);

  const feedback = await f.call(
    'log_feedback',
    'ST001',
    'teen',
    {
      student_id: 'ST001',
      text: '   ',
    }
  );

  const escalation = await f.call(
    'escalate_to_coach',
    'ST001',
    'teen',
    {
      student_id: 'ST001',
      reason: '   ',
      summary: '   ',
    }
  );

  assert.equal(
    feedback.body.error.code,
    'invalid_request'
  );

  assert.equal(
    escalation.body.error.code,
    'invalid_request'
  );

  assert.deepEqual(f.logs(), []);
});


test('audit log uses simulated time, not system clock', async (t) => {
  const f = fixture(t);

  const res = await f.call(
    'log_feedback',
    'ST001',
    'teen',
    {
      student_id: 'ST001',
      text: 'The session was helpful.',
    }
  );

  assert.equal(res.body.ok, true);

  assert.equal(
    f.logs()[0].timestamp,
    f.store.data.meta.now
  );
});


test('large feedback payload is supported', async (t) => {
  const f = fixture(t);

  const text = 'Feedback '.repeat(150000);

  const res = await f.call(
    'log_feedback',
    'ST001',
    'teen',
    {
      student_id: 'ST001',
      text,
    }
  );

  assert.equal(res.body.ok, true);
  assert.equal(f.logs()[0].args.text, text);
});

test('rejects a new time less than 12 hours away', async (t) => {
  const f = fixture(t);

  const original = structuredClone(f.store.data.sessions);

  const res = await reschedule(
    f, 'S001', '2026-12-21T10:01:00+05:30'
  );

  assert.equal(res.body.ok, false);
  assert.equal(res.body.error.code, 'invalid_request');
  assert.deepEqual(f.store.data.sessions, original);
  assert.deepEqual(f.logs(), []);
});


test('accepts a new time exactly 12 hours away', async (t) => {
  const f = fixture(t);

  const res = await reschedule(
    f, 'S001', '2026-12-21T22:00:00+05:30'
  );

  assert.equal(res.body.ok, true);
});


test('paused students cannot reschedule but can request help', async (t) => {
  const f = fixture(t);

  // The real paused student has no future sessions.
  // Create a controlled future appointment to isolate this rule.
  const session = f.store.data.sessions.find(
    s => s.session_id === 'S061'
  );

  session.status = 'scheduled';
  session.start = '2026-12-28T15:00:00+05:30';

  const move = await reschedule(
    f, 'S061', '2026-12-29T15:00:00+05:30', 'ST013'
  );

  assert.equal(move.body.ok, false);
  assert.equal(move.body.error.code, 'invalid_request');
  assert.match(move.body.error.message, /active students/i);
  assert.deepEqual(f.logs(), []);

  const help = await f.call(
    'escalate_to_coach', 'ST013', 'teen',
    {
      student_id: 'ST013',
      reason: 'resume_programme',
      summary: 'I would like help resuming my sessions.',
    }
  );

  assert.equal(help.body.ok, true);
  assert.equal(f.logs().length, 1);
});


test('allows moving an existing winter-break session out of the break', async (t) => {
  const f = fixture(t);

  const res = await reschedule(
    f, 'S068', '2027-01-04T18:30:00+05:30', 'ST015'
  );

  assert.equal(res.body.ok, true);
  assert.equal(
    res.body.data.session.start,
    '2027-01-04T18:30:00+05:30'
  );
});


test('rescheduling changes upcoming session order', async (t) => {
  const f = fixture(t);

  const res = await reschedule(
    f, 'S001', '2027-01-06T18:00:00+05:30'
  );

  assert.equal(res.body.ok, true);

  const read = await f.call(
    'list_sessions', 'ST001', 'teen',
    { student_id: 'ST001', status: 'upcoming' }
  );

  assert.deepEqual(
    read.body.data.sessions.map(s => s.session_id),
    ['S016', 'S001']
  );
});


test('restart preserves sessions, action history and quota; reset clears them', async (t) => {
  const f = fixture(t);
  const original = structuredClone(f.store.data.sessions);

  for (const day of ['22', '23', '24']) {
    const res = await reschedule(
      f, 'S001', `2026-12-${day}T12:00:00+05:30`
    );

    assert.equal(res.body.ok, true);
  }

  const feedback = await f.call(
    'log_feedback', 'ST001', 'teen',
    { student_id: 'ST001', text: 'Helpful sessions.' }
  );

  assert.equal(feedback.body.ok, true);

  // Recreate the store and app without calling reset.
  const restarted = createStore({ logPath: f.logPath });
  const app = createApp({ store: restarted });

  assert.deepEqual(restarted.actions, f.logs());
  assert.equal(restarted.actions.length, 4);

  const read = await request(app).post('/tools/list_sessions').send({
    caller_id: 'ST001',
    role: 'teen',
    args: { student_id: 'ST001', status: 'upcoming' },
  });

  assert.equal(read.body.ok, true);

  assert.equal(
    read.body.data.sessions.find(s => s.session_id === 'S001').start,
    '2026-12-24T12:00:00+05:30'
  );

  const move = await request(app).post('/tools/reschedule_session').send({
    caller_id: 'ST001',
    role: 'teen',
    args: {
      session_id: 'S001',
      new_datetime: '2026-12-25T12:00:00+05:30',
    },
  });

  assert.equal(move.body.ok, false);
  assert.match(move.body.error.message, /monthly limit/i);
  assert.equal(f.logs().length, 4);

  const reset = await request(app).post('/reset');

  assert.equal(reset.body.ok, true);
  assert.deepEqual(restarted.data.sessions, original);
  assert.deepEqual(f.logs(), []);

  const fresh = createStore({ logPath: f.logPath });

  assert.deepEqual(fresh.data.sessions, original);
  assert.deepEqual(fresh.actions, []);
});


test('inconsistent action history refuses startup', (t) => {
  const f = fixture(t);

  f.store.appendAction({
    tool: 'reschedule_session',
    student_id: 'ST001',
    timestamp: f.store.data.meta.now,
    args: {
      session_id: 'S001',
      new_datetime: '2026-12-28T12:00:00+05:30',
    },
    previous_datetime: '2026-12-23T18:00:00+05:30',
  });

  assert.throws(
    () => createStore({ logPath: f.logPath }),
    /Invalid action log at line 1/
  );
});

test('mentor slot release allows another student to claim the freed time', async (t) => {
  const f = fixture(t);

  const blocked = await reschedule(
    f, 'S001', '2026-12-26T16:00:00+05:30', 'ST001'
  );
  assert.equal(blocked.body.ok, false);

  const moved = await reschedule(
    f, 'S002', '2026-12-27T16:00:00+05:30', 'ST005'
  );
  assert.equal(moved.body.ok, true);

  const claimed = await reschedule(
    f, 'S001', '2026-12-26T16:00:00+05:30', 'ST001'
  );
  assert.equal(claimed.body.ok, true);

  const nowBlocked = await reschedule(
    f, 'S002', '2026-12-26T16:00:00+05:30', 'ST005'
  );
  assert.equal(nowBlocked.body.ok, false);
});

test('unrelated student conflicting or corrupted session does not block reschedule', async (t) => {
  const f = fixture(t);

  const dupIndex = f.store.data.sessions.findIndex(
    (s, idx) => s.session_id === 'S057' && idx > 0
  );
  f.store.data.sessions[dupIndex].start = '2026-12-14T19:30:00+05:30';

  const res = await reschedule(
    f, 'S001', '2026-12-28T17:30:00+05:30', 'ST001'
  );
  assert.equal(res.body.ok, true);
});

test('winter break exact end-of-session boundary', async (t) => {
  const f = fixture(t);

  const endsAtMidnight = await reschedule(
    f, 'S001', '2026-12-29T23:15:00+05:30', 'ST001'
  );
  assert.equal(endsAtMidnight.body.ok, true);

  await f.reset();

  const overlapsBreak = await reschedule(
    f, 'S001', '2026-12-29T23:16:00+05:30', 'ST001'
  );
  assert.equal(overlapsBreak.body.ok, false);
  assert.equal(overlapsBreak.body.error.code, 'invalid_request');
});