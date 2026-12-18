import { listStudents } from './students.js';
import { getRoadmap } from './roadmaps.js';
import { listSessions } from './sessions.js';
import { getProgress } from './progress.js';
import { searchFaqs } from './faqs.js';

import {
  rescheduleSession,
  escalateToCoach,
  logFeedback,
} from './actions.js';

function string(description) {
  return {
    type: 'string',
    minLength: 1,
    pattern: '\\S',
    description,
  };
}

function date(description) {
  return {
    type: 'string',
    format: 'date',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description,
  };
}

function object(properties, required = []) {
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

const studentId = string(
  'Student ID returned by list_students. ' +
  'Never guess or invent a student ID.'
);

const tools = [
  {
    name: 'list_students',

    description:
      'Discover students the current caller is authorized ' +
      'to act for. Call this before student-specific tools ' +
      'when the student ID is unknown. An optional name ' +
      'filter performs case-insensitive partial matching. ' +
      'If multiple students match, ask the user which one ' +
      'they mean. An empty list does not imply that the ' +
      'student exists outside the caller access scope.',

    parameters: object({
      name: string(
        'Optional full or partial student name.'
      ),
    }),

    handler: listStudents,
  },

  {
    name: 'get_roadmap',

    description:
      'Retrieve an authorized student roadmap, including ' +
      'goals, milestone statuses and due dates. Use for ' +
      'questions about planned work, completed milestones ' +
      'and remaining goals. Use get_progress for dated ' +
      'activity records. If not_found is returned, no roadmap ' +
      'is available. If needs_clarification is returned, ' +
      'report the uncertainty and do not invent a status.',

    parameters: object({
      student_id: studentId,
    }, ['student_id']),

    handler: getRoadmap,
  },

  {
    name: 'list_sessions',

    description:
      'Retrieve mentoring sessions for an authorized student, ' +
      'ordered by start time. Use upcoming for future ' +
      'scheduled appointments and past for historical sessions. ' +
      'Omit status to retrieve all recorded sessions. ' +
      'Use this tool to obtain a session ID before rescheduling. ' +
      'Only family-safe summaries are returned. A null summary ' +
      'means no summary is available, not that nothing happened.',

    parameters: object({
      student_id: studentId,

      status: {
        type: 'string',
        enum: ['upcoming', 'past'],
        description:
          'Optional session filter. Omit for all sessions.',
      },
    }, ['student_id']),

    handler: listSessions,
  },

  {
    name: 'get_progress',

    description:
      'Retrieve dated progress entries for an authorized ' +
      'student. Useful for recent activity, accomplishments ' +
      'and recorded difficulties. Date boundaries are inclusive. ' +
      'Omit either boundary for an open-ended range. ' +
      'An empty entries array means no matching records, ' +
      'not necessarily that the student made no progress.',

    parameters: object({
      student_id: studentId,

      from: date(
        'Optional inclusive start date in YYYY-MM-DD format.'
      ),

      to: date(
        'Optional inclusive end date in YYYY-MM-DD format.'
      ),
    }, ['student_id']),

    handler: getProgress,
  },

  {
    name: 'search_faqs',

    description:
      'Search applicable Alcovia programme policies and FAQs. ' +
      'Use for general questions about refunds, rescheduling, ' +
      'session duration, workshops, payments and support. ' +
      'Results are ranked by relevance and restricted by role. ' +
      'Superseded versions are excluded. This tool does not ' +
      'retrieve personal student records or perform actions. ' +
      'If results are empty, explain that no matching policy ' +
      'was found rather than guessing.',

    parameters: object({
      query: string(
        'Natural-language question about an Alcovia policy.'
      ),
    }, ['query']),

    handler: searchFaqs,
  },

  {
    name: 'reschedule_session',

    description:
      'ACTION: Move an existing future scheduled session. ' +
      'First identify the student and session using ' +
      'list_students and list_sessions as necessary. ' +
      'Call only when the user has clearly requested or ' +
      'confirmed the exact new date and time. ' +
      'The student must be active. Both the existing and new ' +
      'appointment must be at least 12 hours away. A student ' +
      'can make up to three successful moves per calendar month. ' +
      'The service rejects winter-break times and appointments ' +
      'that overlap another session for the student or mentor. ' +
      'Success changes the session for subsequent calls. ' +
      'If rejected, explain the error and do not claim that ' +
      'the appointment was moved. Do not automatically retry ' +
      'with a different time without user approval.',

    parameters: object({
      session_id: string(
        'Exact session ID obtained from list_sessions.'
      ),

      new_datetime: string(
        'New ISO 8601 datetime with explicit timezone, ' +
        'for example 2026-12-28T17:30:00+05:30.'
      ),
    }, ['session_id', 'new_datetime']),

    handler: rescheduleSession,
  },

  {
    name: 'escalate_to_coach',

    description:
      'ACTION: Record a task for the assigned coach of an ' +
      'authorized student. Use when the user requests human ' +
      'assistance, a mentor change, or help resolving an issue. ' +
      'Provide a concise reason and a factual summary. ' +
      'Do not include unrelated private information. ' +
      'The assigned coach is determined by the service. ' +
      'Success means a task was recorded, not that a coach ' +
      'has been notified or the issue has been resolved.',

    parameters: object({
      student_id: studentId,

      reason: string(
        'Concise reason, such as mentor_change or scheduling.'
      ),

      summary: string(
        'Factual summary of the concern and requested help.'
      ),
    }, ['student_id', 'reason', 'summary']),

    handler: escalateToCoach,
  },

  {
    name: 'log_feedback',

    description:
      'ACTION: Record feedback or a complaint concerning an ' +
      'authorized student. Use when the user explicitly wants ' +
      'their feedback recorded. Preserve the substance of their ' +
      'message without inventing details. Success returns a ' +
      'feedback ID. This does not send a notification, guarantee ' +
      'a response or create a coach task. Use escalate_to_coach ' +
      'when human intervention is explicitly requested.',

    parameters: object({
      student_id: studentId,

      text: string(
        'The feedback or complaint to record.'
      ),
    }, ['student_id', 'text']),

    handler: logFeedback,
  },
];

export const toolRegistry = new Map(
  tools.map((tool) => [tool.name, tool])
);

export function getToolDefinitions() {
  return tools.map(({
    name,
    description,
    parameters,
  }) => ({
    name,
    description,
    parameters,
  }));
}