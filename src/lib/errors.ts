export class HttpError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const errors = {
  badRequest(message: string, code = "BAD_REQUEST") {
    return new HttpError(400, code, message);
  },
  unauthorized(message: string, code = "UNAUTHORIZED") {
    return new HttpError(401, code, message);
  },
  forbidden(message: string, code = "FORBIDDEN") {
    return new HttpError(403, code, message);
  },
  notFound(message: string, code = "NOT_FOUND") {
    return new HttpError(404, code, message);
  },
  conflict(message: string, code = "CONFLICT") {
    return new HttpError(409, code, message);
  },
  internal(message: string, code = "INTERNAL") {
    return new HttpError(500, code, message);
  },
};
