import { z } from "zod";

export const companyRulesFileSchema = z.object({
  localAgentsOnly: z.boolean(),
});
