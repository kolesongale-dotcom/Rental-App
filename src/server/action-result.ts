import "server-only";
import { ZodError } from "zod";
import { ForbiddenError, NotFoundError, UnauthenticatedError } from "@/lib/permissions/context";
import { fieldErrors, type FormState } from "./validation";

type FieldError = Error & { fields: Record<string, string> };
const hasFields = (e: unknown): e is FieldError =>
  e instanceof Error && typeof (e as { fields?: unknown }).fields === "object";

/** Map known errors from the service layer to a form result; rethrow anything else. */
export function toFormState(e: unknown): FormState {
  if (e instanceof ZodError) return { errors: fieldErrors(e) };
  if (hasFields(e)) return { errors: e.fields, message: e.message };
  if (e instanceof ForbiddenError || e instanceof NotFoundError || e instanceof UnauthenticatedError) {
    return { errors: { form: e.message }, message: e.message };
  }
  throw e;
}
