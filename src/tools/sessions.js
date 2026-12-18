
import { z } from 'zod';

import { assertStudentAccess } from '../auth.js';

import {
  validateArgs,
  nonEmptyString,
} from '../validation.js';

import { normalizeId } from '../utils.js';
import { ToolError } from '../errors.js';

export const listSessionsSchema = z.object({
  student_id: nonEmptyString,

  status: z.enum([
    'upcoming',
    'past',
  ]).optional(),
}).strict();

export function uniqueSessions(sessions, { checkConflicts = false } = {}) {
  const unique = new Map();

  for (const session of sessions) {
    const id = normalizeId(session.session_id);
    const existing = unique.get(id);

    if (!existing) {
      unique.set(id, session);
      continue;
    }

    if (
      checkConflicts &&
      JSON.stringify(existing) !== JSON.stringify(session)
    ) {
      throw new ToolError(
        'needs_clarification',
        'Conflicting records exist for this session.'
      );
    }
  }

  return [...unique.values()];
}

export function serializeSession(session) {
  return {
    session_id: session.session_id,
    student_id: normalizeId(session.student_id),
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,

    summary:
      typeof session.summary_for_family === 'string'
        ? session.summary_for_family.trim() || null
        : null,
  };
}

export function listSessions(store, caller, args) {
  const { student_id, status } = validateArgs(
    listSessionsSchema,
    args
  );

  const student = assertStudentAccess(
    store,
    caller,
    student_id
  );

  const now = store.now().getTime();

  const studentSessions = store.data.sessions.filter(
    (session) =>
      normalizeId(session.student_id) ===
      normalizeId(student.student_id)
  );

  let sessions = uniqueSessions(studentSessions, {
    checkConflicts: true,
  });

  if (sessions.some(
    (session) => !Number.isFinite(Date.parse(session.start))
  )) {
    throw new ToolError(
      'needs_clarification',
      'A session has an invalid start time.'
    );
  }

  if (status === 'upcoming') {
    sessions = sessions.filter(
      (session) =>
        session.status === 'scheduled' &&
        Date.parse(session.start) >= now
    );
  }

  if (status === 'past') {
    sessions = sessions.filter(
      (session) =>
        Date.parse(session.start) < now
    );
  }

  sessions.sort(
    (a, b) =>
      Date.parse(a.start) - Date.parse(b.start) ||
      a.session_id.localeCompare(b.session_id)
  );

  return {
    sessions: sessions.map(serializeSession),
  };
}
