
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
  normalizeName,
} from '../utils.js';

export const getRoadmapSchema = z.object({
  student_id: nonEmptyString,
}).strict();

function findContradiction(roadmap, progressLogs) {
  const updatedAt = normalizeDate(roadmap.updated_at);

  if (!updatedAt) {
    throw new ToolError(
      'needs_clarification',
      'The roadmap update date is invalid.'
    );
  }

  const newerEntries = progressLogs.filter((entry) => {
    const date = normalizeDate(entry.date);

    return (
      normalizeId(entry.student_id) ===
        normalizeId(roadmap.student_id) &&
      date !== null &&
      date > updatedAt
    );
  });

  for (const goal of roadmap.goals) {
    for (const milestone of goal.milestones) {
      if (milestone.status !== 'done') {
        continue;
      }

      const title = normalizeName(milestone.title);

      const conflictingEntry = newerEntries.find((entry) => {
        const text = normalizeName(entry.text);
        const index = text.indexOf(title);

        if (index === -1) {
          return false;
        }

        const remainder = text
          .slice(index + title.length)
          .replace(/^['"’”\s]+/, '');

        return /^(?:(?:is|remains)\s+)?(?:still\s+)?(?:pending|incomplete|unfinished|not (?:done|complete|completed|submitted))\b/
          .test(remainder);
      });

      if (conflictingEntry) {
        return {
          milestone,
          entry: conflictingEntry,
        };
      }
    }
  }

  return null;
}

export function getRoadmap(store, caller, args) {
  const { student_id } = validateArgs(
    getRoadmapSchema,
    args
  );

  const student = assertStudentAccess(
    store,
    caller,
    student_id
  );

  const roadmap = store.data.roadmaps.find(
    (item) =>
      normalizeId(item.student_id) ===
      normalizeId(student.student_id)
  );

  if (!roadmap) {
    throw new ToolError(
      'not_found',
      'No roadmap is available for this student.'
    );
  }

  const conflict = findContradiction(
    roadmap,
    store.data.progress_logs
  );

  if (conflict) {
    throw new ToolError(
      'needs_clarification',
      `Milestone "${conflict.milestone.title}" is marked ` +
      `done in the roadmap, but progress entry ` +
      `${conflict.entry.log_id} dated ` +
      `${normalizeDate(conflict.entry.date)} indicates ` +
      `it is unfinished. Please confirm with the coach.`
    );
  }

  return {
    student_id: student.student_id,
    updated_at: roadmap.updated_at,

    goals: roadmap.goals.map((goal) => ({
      goal_id: goal.goal_id,
      title: goal.title,

      milestones: goal.milestones.map((milestone) => ({
        milestone_id: milestone.milestone_id,
        title: milestone.title,
        status: milestone.status,
        due_date: milestone.due_date,
      })),
    })),
  };
}
