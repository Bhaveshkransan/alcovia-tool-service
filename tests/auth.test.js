
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';

import {
  resolveCaller,
  assertStudentAccess,
} from '../src/auth.js';

import {
  normalizeDate,
} from '../src/utils.js';

const app = createApp();

function listStudents(caller_id, role, args = {}) {
  return request(app)
    .post('/tools/list_students')
    .send({ caller_id, role, args });
}

test('teen can only discover their own record', async () => {
  const res = await listStudents('ST001', 'teen');

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);

  assert.deepEqual(
    res.body.data.students.map(s => s.student_id),
    ['ST001']
  );
});

test('parent can access multiple linked children', async () => {
  const res = await listStudents('P004', 'parent');

  assert.equal(res.status, 200);

  assert.deepEqual(
    res.body.data.students.map(s => s.student_id),
    ['ST005', 'ST006']
  );
});

test('two parents can access the same child', async () => {
  for (const id of ['P006', 'P007']) {
    const res = await listStudents(id, 'parent');

    assert.equal(res.status, 200);

    assert.deepEqual(
      res.body.data.students.map(s => s.student_id),
      ['ST008']
    );
  }
});

test('caller cannot impersonate another role', async () => {
  const res = await listStudents('P001', 'coach');

  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'forbidden');
});

test('unknown caller is rejected', async () => {
  const res = await listStudents('P999', 'parent');

  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'forbidden');
});

test('name search cannot bypass authorization', async () => {
  const res = await listStudents(
    'P001',
    'parent',
    { name: 'Diya' }
  );

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.students, []);
});

test('ambiguous normalized names return both matches', async () => {
  const res = await listStudents(
    'C02',
    'coach',
    { name: ' AARAV ' }
  );

  assert.equal(res.status, 200);

  assert.deepEqual(
    res.body.data.students.map(s => s.student_id),
    ['ST003', 'ST011']
  );
});

test('student responses contain only allowed fields', async () => {
  const res = await listStudents('P001', 'parent');

  assert.equal(res.status, 200);

  assert.deepEqual(
    Object.keys(res.body.data.students[0]).sort(),
    [
      'student_id',
      'name',
      'grade',
      'coach_id',
      'status',
    ].sort()
  );
});

test('invalid argument types are rejected', async () => {
  const res = await listStudents(
    'P001',
    'parent',
    { name: 123 }
  );

  assert.equal(res.status, 400);
  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});

test('missing caller identity is rejected', async () => {
  const res = await request(app)
    .post('/tools/list_students')
    .send({
      role: 'parent',
      args: {},
    });

  assert.equal(res.status, 400);
  assert.equal(
    res.body.error.code,
    'invalid_request'
  );
});

test('cross-student access is forbidden', () => {
  const store = createStore();

  const caller = resolveCaller(store, {
    caller_id: 'P001',
    role: 'parent',
  });

  assert.throws(
    () => assertStudentAccess(store, caller, 'ST002'),
    (error) => error.code === 'forbidden'
  );
});

test('date normalization handles messy and impossible dates', () => {
  assert.equal(
    normalizeDate('17/12/2026'),
    '2026-12-17'
  );

  assert.equal(
    normalizeDate('2026-02-30'),
    null
  );
});
