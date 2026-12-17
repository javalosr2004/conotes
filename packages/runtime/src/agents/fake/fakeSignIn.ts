import { randomUUID } from "node:crypto";
import {
  methods,
  RequestError,
  type AgentContext,
  type AuthMethod,
  type JsonRpcId,
} from "@agentclientprotocol/sdk";
import { z } from "zod";

export const fakeSignInSchema = z.strictObject({
  key: z.string().min(1),
  code: z.string().min(1),
});

export type FakeSignIn = z.infer<typeof fakeSignInSchema>;

export const fakeSignInPage = "https://sign-in.example/device";

export interface FakeAuth {
  authMethods: AuthMethod[];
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
  return {
    authMethods:
      signIn === undefined
        ? []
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
            { type: "terminal", id: "terminal", name: "Sign in in a terminal" },
          ],
    required: () => {
      if (!signedIn) throw RequestError.authRequired();
    },
    authenticate: async (client, requestId, methodId) => {
      if (signIn === undefined) return;
      if (methodId === "api-key") {
        const key = await ask(client, requestId, "Paste your Fake API key.", {
          name: "key",
          title: "API key",
        });
        if (key !== signIn.key) {
          throw new RequestError(refusedCode, "That API key was not accepted");
        }
      } else if (methodId === "browser") {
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
        if (code !== signIn.code) {
          throw new RequestError(refusedCode, "That code was not accepted");
        }
      } else {
        throw RequestError.invalidParams(undefined, `No method ${methodId}`);
      }
      signedIn = true;
    },
  };
}
