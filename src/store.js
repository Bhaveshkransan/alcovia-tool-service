import {
  readFileSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeId } from './utils.js';

const DEFAULT_DATA_DIR = fileURLToPath(
  new URL('../data/', import.meta.url)
);

const DEFAULT_LOG_PATH = fileURLToPath(
  new URL('../actions_log.jsonl', import.meta.url)
);

const DATASETS = [
  'students',
  'parents',
  'coaches',
  'roadmaps',
  'sessions',
  'progress_logs',
  'faqs',
  'meta',
];

// Recover successful actions in their original order.
function restoreActions(state, logPath) {
  let contents;

  try {
    contents = readFileSync(logPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }

  const actions = [];

  for (const [index, line] of contents.split('\n').entries()) {
    if (!line.trim()) continue;

    try {
      const action = JSON.parse(line);

      if (
        !action ||
        !['reschedule_session', 'escalate_to_coach', 'log_feedback']
          .includes(action.tool) ||
        typeof action.student_id !== 'string' ||
        !Number.isFinite(Date.parse(action.timestamp)) ||
        !action.args ||
        typeof action.args !== 'object'
      ) {
        throw new Error('Invalid action record');
      }

      if (action.tool === 'reschedule_session') {
        const { session_id, new_datetime } = action.args;

        if (
          typeof session_id !== 'string' ||
          typeof new_datetime !== 'string' ||
          !Number.isFinite(Date.parse(new_datetime)) ||
          typeof action.previous_datetime !== 'string'
        ) {
          throw new Error('Invalid reschedule record');
        }

        const matches = state.sessions.filter(
          session =>
            normalizeId(session.session_id) === normalizeId(session_id)
        );

        if (
          matches.length === 0 ||
          matches.some(session =>
            normalizeId(session.student_id) !== normalizeId(action.student_id) ||
            session.start !== action.previous_datetime
          )
        ) {
          throw new Error('Inconsistent reschedule history');
        }

        for (const session of matches) {
          session.start = new_datetime;
        }
      }

      actions.push(action);
    } catch {
      // Never silently discard history or start with partial state.
      throw new Error(
        `Invalid action log at line ${index + 1}. Recovery aborted.`
      );
    }
  }

  return actions;
}

export function createStore({
  dataDir = DEFAULT_DATA_DIR,
  logPath = DEFAULT_LOG_PATH,
} = {}) {
  function loadData() {
    const data = Object.fromEntries(
      DATASETS.map((name) => [
        name,
        JSON.parse(
          readFileSync(
            join(dataDir, `${name}.json`),
            'utf8'
          )
        ),
      ])
    );

    if (!Number.isFinite(Date.parse(data.meta.now))) {
      throw new Error('Invalid simulated clock');
    }

    return data;
  }

  let state = loadData();
  let actions = restoreActions(state, logPath);

  return {
    get data() {
      return state;
    },

    get actions() {
      return actions;
    },

    now() {
      return new Date(state.meta.now);
    },

    appendAction(action) {
      appendFileSync(
        logPath,
        JSON.stringify(action) + '\n',
        'utf8'
      );

      actions.push(action);
    },

    reset() {
      const originalData = loadData();

      writeFileSync(logPath, '', 'utf8');

      state = originalData;
      actions = [];
    },
  };
}