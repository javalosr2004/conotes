import { z } from "zod";
import { protocolVersion } from "../version";

export const versionField = { v: z.literal(protocolVersion) };
