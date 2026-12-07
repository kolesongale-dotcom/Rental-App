/** The resolved identity every staff query and action runs under. Pure types. */
export type PropertyScope = { all: true } | { all: false; ids: readonly string[] };

export type StaffContext = {
  sessionId: string;
  userId: string;
  name: string;
  email: string;
  companyId: string;
  membershipId: string;
  role: { id: string; key: string; name: string; isSystem: boolean };
  permissions: ReadonlySet<string>;
  propertyScope: PropertyScope;
};

/** 403: the user is signed in but the role lacks the permission. */
export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = "You do not have permission to do that.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/** 404: the record does not exist or is outside the user's properties (no existence leak). */
export class NotFoundError extends Error {
  readonly status = 404;
  constructor(message = "Not found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** 401: no valid session. */
export class UnauthenticatedError extends Error {
  readonly status = 401;
  constructor(message = "Please sign in.") {
    super(message);
    this.name = "UnauthenticatedError";
  }
}
