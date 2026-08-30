/**
 * Typed application errors.
 *
 * Anything thrown as an `AppError` is safe to show a user and is translated
 * by the API layer into the `ApiError` envelope with the right HTTP status.
 * Anything else that escapes is a bug and becomes a generic 500.
 */

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly meta?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    status = 400,
    opts: { fields?: Record<string, string>; meta?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.fields = opts.fields;
    this.meta = opts.meta;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.fields ? { fields: this.fields } : {}),
        ...(this.meta ? { meta: this.meta } : {}),
      },
    };
  }
}

export const badRequest = (message: string, fields?: Record<string, string>) =>
  new AppError('bad_request', message, 400, { fields });

export const unauthorized = (message = 'Sign in to continue.') =>
  new AppError('unauthorized', message, 401);

export const forbidden = (message = 'You do not have access to this resource.') =>
  new AppError('forbidden', message, 403);

export const notFound = (what = 'Resource') => new AppError('not_found', `${what} not found.`, 404);

/** Used when a booking races another for the same nights. */
export const conflict = (message: string, meta?: Record<string, unknown>) =>
  new AppError('conflict', message, 409, { meta });

export const unprocessable = (message: string, meta?: Record<string, unknown>) =>
  new AppError('unprocessable', message, 422, { meta });

export const rateLimited = (message = 'Too many requests. Try again shortly.') =>
  new AppError('rate_limited', message, 429);

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/** Collects field errors so a form can show every problem in one pass. */
export class ValidationCollector {
  private readonly fields: Record<string, string> = {};

  add(field: string, message: string): this {
    if (!(field in this.fields)) this.fields[field] = message;
    return this;
  }

  require(field: string, value: unknown, message = 'This field is required.'): this {
    if (value === undefined || value === null || value === '') this.add(field, message);
    return this;
  }

  check(field: string, ok: boolean, message: string): this {
    if (!ok) this.add(field, message);
    return this;
  }

  get ok(): boolean {
    return Object.keys(this.fields).length === 0;
  }

  throwIfInvalid(message = 'Please correct the highlighted fields.'): void {
    if (!this.ok) throw badRequest(message, this.fields);
  }
}
