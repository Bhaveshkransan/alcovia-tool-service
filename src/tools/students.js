
import { z } from 'zod';

import {
  getAuthorizedStudents,
} from '../auth.js';

import {
  validateArgs,
  nonEmptyString,
} from '../validation.js';

import {
  normalizeName,
} from '../utils.js';

export const listStudentsSchema = z.object({
  name: nonEmptyString.optional(),
}).strict();

export function listStudents(store, caller, args) {
  const { name } = validateArgs(
    listStudentsSchema,
    args
  );

  let students = getAuthorizedStudents(
    store,
    caller
  );

  if (name !== undefined) {
    const search = normalizeName(name);

    students = students.filter(
      (student) =>
        normalizeName(student.name).includes(search)
    );
  }

  return {
    students: students.map((student) => ({
      student_id: student.student_id,
      name: student.name.trim(),
      grade: student.grade,
      coach_id: student.coach_id,
      status: student.status,
    })),
  };
}
