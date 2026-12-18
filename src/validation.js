
import { z } from 'zod';
import { ToolError } from './errors.js';

export const nonEmptyString = z.string()
  .refine(
    (value) => value.trim().length > 0,
    { message: 'Value must not be empty.' }
  );

const requestSchema = z.object({
  caller_id: nonEmptyString,

  role: z.enum([
    'teen',
    'parent',
    'coach',
  ]),

  args: z.record(
    z.string(),
    z.unknown()
  ),
}).strict();

function validate(schema, input) {
  const result = schema.safeParse(input);

  if (!result.success) {
    const issue = result.error.issues[0];

    const field = issue.path.join('.') || 'request';

    throw new ToolError(
      'invalid_request',
      `${field}: ${issue.message}`
    );
  }

  return result.data;
}

export function validateRequest(body) {
  // Zod's record parser may discard this key before strict
  // argument validation sees it. Reject it in the raw request.
  if (Object.hasOwn(body?.args ?? {}, '__proto__')) {
    throw new ToolError(
      'invalid_request',
      'Unexpected argument field.'
    );
  }

  return validate(requestSchema, body);
}
export function validateArgs(schema, args) {
  return validate(schema, args);
}
