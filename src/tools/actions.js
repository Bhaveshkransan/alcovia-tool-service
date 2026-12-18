
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { assertStudentAccess } from '../auth.js';
import { ToolError } from '../errors.js';

import {
  validateArgs,
  nonEmptyString,
} from '../validation.js';

import {
  normalizeId,
  normalizeDate,
} from '../utils.js';

import {
  uniqueSessions,
  serializeSession,
} from './sessions.js';

// Current rescheduling policy: FAQ F017.
const MIN_NOTICE_HOURS = 12;
const MAX_MONTHLY_RESCHEDULES = 3;

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const rescheduleSessionSchema = z.object({
  session_id: nonEmptyString,
  new_datetime: nonEmptyString,
}).strict();

export const escalateToCoachSchema = z.object({
  student_id: nonEmptyString,
  reason: nonEmptyString,
  summary: nonEmptyString,
}).strict();

export const logFeedbackSchema = z.object({
  student_id: nonEmptyString,
  text: nonEmptyString,
}).strict();


// Validate calendar dates, clock times and explicit timezone.
function parseDatetime(value) {
  const input = value.trim();

  const pattern =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

  const match = input.match(pattern);

  if (!match || !normalizeDate(match[1])) {
    throw new ToolError(
      'invalid_request',
      'Use a valid ISO datetime with an explicit timezone.'
    );
  }

  const timestamp = Date.parse(input);

  if (!Number.isFinite(timestamp)) {
    throw new ToolError(
      'invalid_request',
      'Invalid datetime.'
    );
  }

  return timestamp;
}


// Get the calendar date in the programme's timezone.
function localDate(timestamp, timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(timestamp));

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value])
  );

  return `${values.year}-${values.month}-${values.day}`;
}


// Winter break policy: FAQ F016.
function isWinterBreak(timestamp, timezone) {
  const monthDay = localDate(
    timestamp,
    timezone
  ).slice(5);

  return (
    monthDay >= '12-30' ||
    monthDay <= '01-03'
  );
}


function recordAction(
  store,
  caller,
  tool,
  studentId,
  args,
  data,
  extra = {}
) {
  store.appendAction({
    tool,
    caller_id: caller.caller_id,
    role: caller.role,
    timestamp: store.data.meta.now,
    student_id: studentId,
    args,
    data,
    ...extra,
  });
}


function countMonthlyReschedules(store, studentId) {
  const timezone = store.data.meta.timezone;

  const currentMonth = localDate(
    store.now().getTime(),
    timezone
  ).slice(0, 7);

  return store.actions.filter((action) =>
    action.tool === 'reschedule_session' &&

    normalizeId(action.student_id) ===
      normalizeId(studentId) &&

    localDate(
      Date.parse(action.timestamp),
      timezone
    ).slice(0, 7) === currentMonth
  ).length;
}


function hasSchedulingConflict(
  store,
  targetSession,
  newStart,
  newEnd
) {
  const relevantSessions = store.data.sessions.filter((other) => {
    if (
      normalizeId(other.session_id) ===
      normalizeId(targetSession.session_id)
    ) {
      return false;
    }

    const sameStudent =
      normalizeId(other.student_id) ===
      normalizeId(targetSession.student_id);

    const sameMentor =
      other.mentor_id === targetSession.mentor_id;

    return sameStudent || sameMentor;
  });

  let deduplicated;

  try {
    deduplicated = uniqueSessions(relevantSessions, {
      checkConflicts: true,
    });
  } catch (error) {
    if (
      error instanceof ToolError &&
      error.code === 'needs_clarification'
    ) {
      throw new ToolError(
        'needs_clarification',
        'Unable to verify scheduling availability.'
      );
    }

    throw error;
  }

  return deduplicated.some((other) => {
    if (other.status !== 'scheduled') {
      return false;
    }

    const otherStart = Date.parse(other.start);

    const otherEnd =
      otherStart + other.duration_min * MINUTE_MS;

    if (
      !Number.isFinite(otherStart) ||
      !Number.isFinite(otherEnd) ||
      otherEnd <= otherStart
    ) {
      throw new ToolError(
        'needs_clarification',
        'Unable to verify scheduling availability.'
      );
    }

    return (
      newStart < otherEnd &&
      newEnd > otherStart
    );
  });
}


// Tool 1: Reschedule a session.
export function rescheduleSession(store, caller, args) {
  const {
    session_id,
    new_datetime,
  } = validateArgs(rescheduleSessionSchema, args);

  const sessionId = normalizeId(session_id);

  const matchingSessions = store.data.sessions.filter(
    (item) =>
      normalizeId(item.session_id) === sessionId
  );

  if (matchingSessions.length === 0) {
    throw new ToolError(
      'not_found',
      'Session not found.'
    );
  }

  const session = matchingSessions[0];

  const student = assertStudentAccess(
    store,
    caller,
    session.student_id
  );

  // Identical duplicates are safe to update together.
  // Conflicting duplicates require human clarification.
  if (matchingSessions.some(
    (item) =>
      JSON.stringify(item) !== JSON.stringify(session)
  )) {
    throw new ToolError(
      'needs_clarification',
      'Conflicting records exist for this session.'
    );
  }

  if (student.status !== 'active') {
    throw new ToolError(
      'invalid_request',
      'Sessions can only be moved for active students.'
    );
  }

  const now = store.now().getTime();
  const oldStart = Date.parse(session.start);

  if (!Number.isFinite(oldStart)) {
    throw new ToolError(
      'needs_clarification',
      'The existing session time is invalid.'
    );
  }

  if (
    session.status !== 'scheduled' ||
    oldStart <= now
  ) {
    throw new ToolError(
      'invalid_request',
      'Only future scheduled sessions can be rescheduled.'
    );
  }

  if (
    oldStart - now <
    MIN_NOTICE_HOURS * HOUR_MS
  ) {
    throw new ToolError(
      'invalid_request',
      'Rescheduling requires at least 12 hours notice.'
    );
  }

  const newStart = parseDatetime(new_datetime);

  if (newStart <= now) {
    throw new ToolError(
      'invalid_request',
      'The new session time must be in the future.'
    );
  }

  if (
    newStart - now <
    MIN_NOTICE_HOURS * HOUR_MS
  ) {
    throw new ToolError(
      'invalid_request',
      'The new session time must be at least 12 hours away.'
    );
  }

  if (newStart === oldStart) {    throw new ToolError(
      'invalid_request',
      'The new time is the same as the current time.'
    );
  }

  if (
    !Number.isFinite(session.duration_min) ||
    session.duration_min <= 0
  ) {
    throw new ToolError(
      'needs_clarification',
      'The session duration is invalid.'
    );
  }

  const newEnd =
    newStart + session.duration_min * MINUTE_MS;

  const timezone = store.data.meta.timezone;

  if (
    isWinterBreak(newStart, timezone) ||
    isWinterBreak(newEnd - 1, timezone)
  ) {
    throw new ToolError(
      'invalid_request',
      'Sessions cannot be booked during the winter break.'
    );
  }

  if (
    countMonthlyReschedules(
      store,
      student.student_id
    ) >= MAX_MONTHLY_RESCHEDULES
  ) {
    throw new ToolError(
      'invalid_request',
      'Monthly limit of 3 reschedules has been reached.'
    );
  }

  if (
    hasSchedulingConflict(
      store,
      session,
      newStart,
      newEnd
    )
  ) {
    throw new ToolError(
      'invalid_request',
      'The requested time overlaps an existing appointment.'
    );
  }

  const updatedSession = {
    ...session,
    start: new_datetime.trim(),
  };

  const data = {
    session: serializeSession(updatedSession),
  };

  // Persist the successful action before mutating state.
  recordAction(
    store,
    caller,
    'reschedule_session',
    student.student_id,
    {
      session_id: session.session_id,
      new_datetime: updatedSession.start,
    },
    data,
    {
      previous_datetime: session.start,
    }
  );

  // Update all identical copies of the session.
  for (const item of matchingSessions) {
    item.start = updatedSession.start;
  }

  return data;
}


// Tool 2: Create a coach task.
export function escalateToCoach(store, caller, args) {
  const {
    student_id,
    reason,
    summary,
  } = validateArgs(escalateToCoachSchema, args);

  const student = assertStudentAccess(
    store,
    caller,
    student_id
  );

  const coach = store.data.coaches.find(
    (item) =>
      item.coach_id === student.coach_id &&
      item.student_ids.includes(student.student_id)
  );

  if (!coach) {
    throw new ToolError(
      'needs_clarification',
      'Unable to determine the assigned coach.'
    );
  }

  const data = {
    task: {
      task_id: `T-${randomUUID()}`,
      student_id: student.student_id,
      coach_id: coach.coach_id,
      reason: reason.trim(),
    },
  };

  recordAction(
    store,
    caller,
    'escalate_to_coach',
    student.student_id,
    {
      student_id: student.student_id,
      reason: reason.trim(),
      summary,
    },
    data
  );

  return data;
}


// Tool 3: Record feedback.
export function logFeedback(store, caller, args) {
  const {
    student_id,
    text,
  } = validateArgs(logFeedbackSchema, args);

  const student = assertStudentAccess(
    store,
    caller,
    student_id
  );

  const data = {
    feedback: {
      feedback_id: `FB-${randomUUID()}`,
      student_id: student.student_id,
    },
  };

  recordAction(
    store,
    caller,
    'log_feedback',
    student.student_id,
    {
      student_id: student.student_id,
      text,
    },
    data
  );

  return data;
}
