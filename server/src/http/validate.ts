import type { z } from "zod";
import { ValidationError } from "../lib/errors.js";

/** Parses input against a schema, turning Zod issues into a 400 with per-field details. */
export function validate<S extends z.ZodType>(schema: S, input: unknown, what = "request body"): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const details = result.error.issues.map((i) => ({ field: i.path.join(".") || "(root)", message: i.message }));
  const summary = details.map((d) => `${d.field}: ${d.message}`).join("; ");
  throw new ValidationError(`Invalid ${what}: ${summary}`, details);
}
