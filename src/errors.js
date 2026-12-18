
const STATUS_CODES = {
  forbidden: 403,
  not_found: 404,
  invalid_request: 400,
  needs_clarification: 400,
};

export class ToolError extends Error {
  constructor(code, message) {
    super(message);

    this.name = 'ToolError';
    this.code = code;
    this.status = STATUS_CODES[code] ?? 500;
  }
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof ToolError) {
    return res.status(err.status).json({
      ok: false,
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }

  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({
      ok: false,
      error: {
        code: 'invalid_request',
        message: 'Malformed or invalid HTTP request.',
      },
    });
  }

  console.error('Unexpected server error:', err);

  return res.status(500).json({
    ok: false,
    error: {
      code: 'invalid_request',
      message: 'The service could not process the request.',
    },
  });
}
