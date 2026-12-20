import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import {
  methods,
  RequestError,
  type AgentContext,
  type AuthMethod,
  type JsonRpcId,
} from "@agentclientprotocol/sdk";
import { z } from "zod";

const terminalFile = z.string().min(1);
export const fakeSignInSchema = z.union([
  z.strictObject({
    key: z.string().min(1),
    code: z.string().min(1),
    terminalFile: terminalFile.optional(),
  }),
  z.strictObject({ terminalFile }),
]);

export type FakeSignIn = z.infer<typeof fakeSignInSchema>;

export const fakeSignInPage = "https://sign-in.example/device";

export interface FakeAuth {
  authMethods: AuthMethod[];
  status: (sessions: number) => {
    state: "authenticated" | "unauthenticated" | "unknown";
  };
  required: () => void;
  authenticate: (
    client: AgentContext,
    requestId: JsonRpcId,
    methodId: string,
  ) => Promise<void>;
}

const refusedCode = -32603;
const acceptedSchema = z.object({
  action: z.literal("accept"),
  content: z.record(z.string(), z.string()),
});

async function ask(
  client: AgentContext,
  requestId: JsonRpcId,
  message: string,
  field: { name: string; title: string },
): Promise<string> {
  const answer = await client.request(methods.client.elicitation.create, {
    requestId,
    mode: "form",
    message,
    requestedSchema: {
      type: "object",
      properties: { [field.name]: { type: "string", title: field.title } },
      required: [field.name],
    },
  });
  const accepted = acceptedSchema.safeParse(answer);
  if (!accepted.success) {
    throw new RequestError(refusedCode, "Sign-in was cancelled");
  }
  return accepted.data.content[field.name] ?? "";
}

export function fakeAuth(signIn: FakeSignIn | undefined): FakeAuth {
  let signedIn = signIn === undefined;
  const web = signIn !== undefined && "key" in signIn ? signIn : undefined;
  const state = () => {
    const file = signIn?.terminalFile;
    return signedIn || (file !== undefined && existsSync(file))
      ? ("authenticated" as const)
      : ("unauthenticated" as const);
  };
  const terminal = {
    type: "terminal",
    id: "terminal",
    name: "Sign in in a terminal",
  } as const;
  return {
    authMethods:
      signIn === undefined
        ? []
        : web === undefined
          ? [terminal]
          : [
              {
                id: "api-key",
                name: "Use an API key",
                description: "Paste a key from the fake console.",
              },
              {
                id: "browser",
                name: "Sign in with a browser",
                description:
                  "Open the sign-in page, then paste the code it shows.",
              },
              terminal,
            ],
    status: (sessions) => ({
      state: signIn === undefined && sessions === 0 ? "unknown" : state(),
    }),
    required: () => {
      if (state() === "unauthenticated") throw RequestError.authRequired();
    },
    authenticate: async (client, requestId, methodId) => {
      if (signIn === undefined) return;
      if (web !== undefined && methodId === "api-key") {
        const key = await ask(client, requestId, "Paste your Fake API key.", {
          name: "key",
          title: "API key",
        });
        if (key !== web.key) {
          throw new RequestError(refusedCode, "That API key was not accepted");
        }
      } else if (web !== undefined && methodId === "browser") {
        await client.request(methods.client.elicitation.create, {
          requestId,
          mode: "url",
          elicitationId: randomUUID(),
          url: `${fakeSignInPage}?user_code=FAKE-CODE`,
          message: "Open the sign-in page and approve CoNotes.",
        });
        const code = await ask(
          client,
          requestId,
          "Paste the code the sign-in page shows.",
          { name: "code", title: "Code" },
        );
        if (code !== web.code) {
          throw new RequestError(refusedCode, "That code was not accepted");
        }
      } else {
        throw RequestError.invalidParams(undefined, `No method ${methodId}`);
      }
      signedIn = true;
      if (signIn.terminalFile !== undefined)
        writeFileSync(signIn.terminalFile, "ok");
    },
  };
}
