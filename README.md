# Alcovia — Assistant Tool Service

A deterministic HTTP tool layer for Alcovia's AI assistant.
Built with Node.js, Express and Zod, without external AI
services or database dependencies.

## Getting Started

Prerequisites: Node.js 20+ and npm.

```bash
npm ci
npm start
```

The service runs on port 3000 by default.
Set `PORT` to override it.

```bash
npm test
```

## API

- `GET /tools` — Tool descriptions and argument schemas.
- `POST /tools/:tool_name` — Execute any of the eight tools.
- `POST /reset` — Restore the original dataset and clear action logs.

Tool requests accept `caller_id`, `role` and `args`.
Responses follow the supplied success/error contract.

## Design

Requests pass through centralized validation and caller
authorization before reaching tool handlers. Responses
explicitly allowlist public fields. The original JSON files
remain unchanged; mutations are maintained in memory and
successful actions are appended to `actions_log.jsonl`.

All business-time decisions use `meta.json`.

## Dataset Findings and Decisions

- Parent relationships support multiple children and multiple
  parents. Access requires consistent recorded relationships.
- Name searches normalize casing and whitespace, returning
  all authorized matches when ambiguous.
- Duplicate sessions are deduplicated; timestamps are
  compared as actual instants. Cancelled and stale sessions
  are excluded from upcoming appointments.
- Progress dates and inconsistent student IDs are normalized.
  Date ranges are inclusive.
- Missing roadmaps return `not_found`; contradictory
  milestone evidence returns `needs_clarification`.
- Internal session notes are never exposed. Internal FAQs
  are available only to verified coaches.
- FAQ search uses deterministic intent matching with a
  conservative IDF-weighted lexical fallback over the latest
  version of each question. Unmatched queries return no results
  rather than guessed answers.
- Rescheduling enforces 12-hour notice, three successful
  moves per student per calendar month, winter breaks,
  active enrollment and student/mentor availability.

## Assumptions and Trade-offs

Caller identities are trusted from the authenticated app.
Unknown or inaccessible student IDs return `forbidden`.
Notice (12 hours) applies to both the existing and requested
appointment times. `get_progress` accepts canonical `YYYY-MM-DD`
input dates while normalizing legacy stored `DD/MM/YYYY` dates.
Datetimes require explicit timezones; back-to-back sessions
are permitted. Winter breaks recur annually.

Mutations are appended to `actions_log.jsonl` and replayed
on startup (failing closed if the log is corrupted) until
cleared by `POST /reset`. The service targets a single process;
synchronous writes avoid interleaving without database overhead.

## Testing

Tests cover official samples, role boundaries, confidential
fields, inconsistent records, policy versions, scheduling
conflicts, failed-action side effects, reset behavior,
malformed requests and payload limits.
