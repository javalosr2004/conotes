import { z } from "zod";

export const chartPointSchema = z.strictObject({
  label: z.string(),
  value: z.number(),
});

export const chartSpecSchema = z.strictObject({
  type: z.enum(["bar", "line"]),
  title: z.string(),
  unit: z.string(),
  data: z.array(chartPointSchema),
});

export type ChartSpec = z.infer<typeof chartSpecSchema>;
