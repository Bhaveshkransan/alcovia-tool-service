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

export const getProgressSchema = z.object({
  student_id: nonEmptyString,
  from: nonEmptyString.optional(),
  to: nonEmptyString.optional(),
}).strict();

// API dates must use the advertised format. Stored data may
// still contain DD/MM/YYYY and is normalized separately.
function parseDateArgument(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  return normalizeDate(value);
}

export function getProgress(store, caller, args) {
  const {
    student_id,
    from,
    to,
  } = validateArgs(
    getProgressSchema,
    args
  );

  const student = assertStudentAccess(
    store,
    caller,
    student_id
  );

  const fromDate =
    from === undefined ? null : parseDateArgument(from);

  const toDate =
    to === undefined ? null : parseDateArgument(to);

  if (from !== undefined && !fromDate) {
    throw new ToolError(
      'invalid_request',
      'Invalid from date. Use YYYY-MM-DD.'
    );
  }

  if (to !== undefined && !toDate) {
    throw new ToolError(
      'invalid_request',
      'Invalid to date. Use YYYY-MM-DD.'
    );
  }

  if (fromDate && toDate && fromDate > toDate) {
    throw new ToolError(
      'invalid_request',
      'The from date cannot be later than the to date.'
    );
  }

  const entries = store.data.progress_logs

    .filter(
      (entry) =>
        normalizeId(entry.student_id) ===
        normalizeId(student.student_id)
    )

    .map((entry) => {
      const date = normalizeDate(entry.date);

      if (!date) {
        throw new ToolError(
          'needs_clarification',
          'A progress entry contains an invalid date.'
        );
      }

      return {
        log_id: entry.log_id,
        student_id: student.student_id,
        date,
        text: entry.text,
      };
    })

    .filter((entry) => {
      if (fromDate && entry.date < fromDate) {
        return false;
      }

      if (toDate && entry.date > toDate) {
        return false;
      }

      return true;
    })

    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.log_id.localeCompare(b.log_id)
    );

  return { entries };
}