/** A user-facing validation failure (shown on the form). `field` defaults to "form". */
export class ValidationError extends Error {
  fields: Record<string, string>;
  constructor(message: string, field = "form") {
    super(message);
    this.name = "ValidationError";
    this.fields = { [field]: message };
  }
}
