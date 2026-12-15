import { z } from "zod";

/** The settings of a type that has none: just `{ id }`. */
export const emptyConfig: z.ZodType<object> = z.object({});
