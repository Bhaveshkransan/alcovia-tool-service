
import { ToolError } from './errors.js';
import { normalizeId } from './utils.js';

export function resolveCaller(store, request) {
  const { caller_id, role } = request;
  const { students, parents, coaches } = store.data;

  let caller;

  switch (role) {
    case 'teen':
      caller = students.find(
        (student) => student.student_id === caller_id
      );
      break;

    case 'parent':
      caller = parents.find(
        (parent) => parent.parent_id === caller_id
      );
      break;

    case 'coach':
      caller = coaches.find(
        (coach) => coach.coach_id === caller_id
      );
      break;

    default:
      throw new ToolError(
        'invalid_request',
        'Invalid caller role.'
      );
  }

  if (!caller) {
    throw new ToolError(
      'forbidden',
      'Caller identity does not match the supplied role.'
    );
  }

  return {
    caller_id,
    role,
    record: caller,
  };
}

export function getAuthorizedStudents(store, caller) {
  const { students } = store.data;

  switch (caller.role) {
    case 'teen':
      return students.filter(
        (student) =>
          student.student_id === caller.caller_id
      );

    case 'parent':
      return students.filter(
        (student) =>
          caller.record.student_ids.includes(
            student.student_id
          ) &&
          student.parent_ids.includes(
            caller.caller_id
          )
      );

    case 'coach':
      return students.filter(
        (student) =>
          caller.record.student_ids.includes(
            student.student_id
          ) &&
          student.coach_id === caller.caller_id
      );

    default:
      return [];
  }
}

export function assertStudentAccess(
  store,
  caller,
  studentId
) {
  const requestedId = normalizeId(studentId);

  const student = getAuthorizedStudents(
    store,
    caller
  ).find(
    (item) =>
      normalizeId(item.student_id) === requestedId
  );

  if (!student) {
    throw new ToolError(
      'forbidden',
      'You do not have access to this student.'
    );
  }

  return student;
}
