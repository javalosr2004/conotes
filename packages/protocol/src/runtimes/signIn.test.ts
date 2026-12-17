import { agentStatusSchema, runtimeSummarySchema } from "./runtimeStatus";
import {
  sealedSchema,
  signInSchema,
  signInStepSchema,
  signInValuesSchema,
} from "./signIn";
import { sealed, secrets, testExamples } from "../testing/examples";
import { runtimeSummary } from "../testing/socketExamples";

const requestId = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const keyField = { name: "key", title: "API key" };

testExamples("sealed secret", sealedSchema, {
  accepts: [sealed],
  rejects: [
    { ...sealed, data: "" },
    { ...sealed, iv: "IUK3UvSGjtr24MK3IUK3" },
    { key: sealed.key, data: sealed.data },
    { ...sealed, secret: "sk-plain" },
  ],
});

testExamples("sign-in step", signInStepSchema, {
  accepts: [
    { kind: "working" },
    {
      kind: "open",
      url: "https://github.com/login/device",
      message: "Enter WDJB-MJHT on the page that opens",
    },
    {
      kind: "enter",
      requestId,
      message: "Paste your API key",
      fields: [keyField],
    },
    {
      kind: "enter",
      requestId,
      message: "Paste the code you get after signing in",
      fields: [
        { name: "code", title: "Code", description: "Shown after sign-in" },
      ],
      url: "https://claude.ai/oauth/authorize?code=true",
    },
    { kind: "done" },
    { kind: "failed", error: "The code expired" },
  ],
  rejects: [
    { kind: "open", url: "javascript:alert(1)", message: "Open" },
    { kind: "open", url: "http://example.com/login", message: "Open" },
    { kind: "open", url: "file:///etc/passwd", message: "Open" },
    { kind: "enter", requestId, message: "Paste the code", fields: [] },
    { kind: "enter", message: "Paste the code", fields: [keyField] },
    {
      kind: "enter",
      requestId: "r1",
      message: "Paste the code",
      fields: [keyField],
    },
    {
      kind: "enter",
      requestId,
      message: "Two keys",
      fields: [keyField, keyField],
    },
    { kind: "failed" },
    { kind: "done", secret: "sk-plain" },
  ],
});

testExamples("sign-in in progress", signInSchema, {
  accepts: [{ methodId: "api-key", step: { kind: "working" } }],
  rejects: [{ methodId: "", step: { kind: "done" } }, { methodId: "api-key" }],
});

testExamples("sign-in values", signInValuesSchema, {
  accepts: [{ key: "sk-test" }, { code: "WDJB-MJHT", note: "" }],
  rejects: [
    { key: 4 },
    { "": "x" },
    Object.fromEntries(
      Array.from({ length: 9 }, (_, index) => [`f${index}`, "x"]),
    ),
  ],
});

testExamples("agent status with a sign-in", agentStatusSchema, {
  accepts: [
    {
      id: "codex",
      name: "Codex",
      state: "needs-sign-in",
      installable: true,
      custom: false,
      models: [],
      efforts: [],
      signInMethods: [
        { id: "api-key", name: "Use an API key" },
        { id: "browser", name: "Sign in with ChatGPT", description: "Paid" },
      ],
      signIn: {
        methodId: "api-key",
        step: { kind: "enter", requestId, message: "Key", fields: [keyField] },
      },
    },
  ],
  rejects: [
    {
      id: "codex",
      name: "Codex",
      state: "needs-sign-in",
      installable: true,
      custom: false,
      models: [],
      efforts: [],
      signIn: { step: { kind: "done" } },
    },
  ],
});

testExamples("runtime summary with its public key", runtimeSummarySchema, {
  accepts: [runtimeSummary],
  rejects: [
    { ...runtimeSummary, publicKey: undefined },
    { ...runtimeSummary, publicKey: "not base64!" },
    { ...runtimeSummary, privateKey: secrets.publicKey },
  ],
});
