import {
  pairingApproveRequestSchema,
  pairingCodeRequestSchema,
  pairingPreviewSchema,
  pairingStartRequestSchema,
  pairingStartedSchema,
  pairingStateSchema,
} from "./pairing";
import { ids, secrets, testExamples } from "../testing/examples";

testExamples("pairing start request", pairingStartRequestSchema, {
  accepts: [
    { name: "MacBook", publicKey: secrets.publicKey },
    {
      name: "MacBook",
      publicKey: secrets.publicKey,
      moving: { id: ids.workspace, name: "Garden" },
    },
    {
      name: "MacBook",
      publicKey: secrets.publicKey,
      joining: { has: [ids.workspace] },
    },
  ],
  rejects: [
    { name: "MacBook" },
    { name: " ", publicKey: secrets.publicKey },
    { name: "MacBook", publicKey: "not base64!" },
    { name: "MacBook", publicKey: secrets.publicKey, owner: "ana" },
  ],
});

testExamples("pairing started", pairingStartedSchema, {
  accepts: [{ pairingId: secrets.token, code: "WDJB-MJHT", expiresAt: ids.at }],
  rejects: [
    { pairingId: secrets.token, code: "wdjb-mjht", expiresAt: ids.at },
    { pairingId: secrets.token, code: "WDJBMJHT", expiresAt: ids.at },
    { pairingId: secrets.token, code: "ILOU-0000", expiresAt: ids.at },
    { pairingId: "p1", code: "WDJB-MJHT", expiresAt: ids.at },
  ],
});

testExamples("pairing preview", pairingPreviewSchema, {
  accepts: [
    {
      name: "MacBook",
      expiresAt: ids.at,
      moving: null,
      several: true,
      workspaces: [
        {
          id: ids.workspace,
          name: "Team notes",
          private: false,
          reconnects: "MacBook",
        },
      ],
    },
  ],
  rejects: [
    { name: "MacBook", expiresAt: ids.at },
    { name: "", expiresAt: ids.at, workspaces: [] },
  ],
});

testExamples("pairing code request", pairingCodeRequestSchema, {
  accepts: [{ code: "WDJB-MJHT" }],
  rejects: [
    { code: "WDJB" },
    { code: "WDJB-MJHT", workspaceId: ids.workspace },
  ],
});

testExamples("pairing approve request", pairingApproveRequestSchema, {
  accepts: [
    { code: "WDJB-MJHT", workspaceIds: [ids.workspace] },
    { code: "WDJB-MJHT", workspaceIds: [] },
  ],
  rejects: [
    { code: "WDJB-MJHT" },
    { code: "WDJB-MJHT", workspaceIds: ["Team notes"] },
  ],
});

testExamples("pairing state", pairingStateSchema, {
  accepts: [
    { state: "waiting" },
    { state: "expired" },
    { state: "moving", token: secrets.token },
    {
      state: "approved",
      runtimeId: "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
      token: secrets.otherToken,
      workspaceId: ids.workspace,
      workspaceName: "Team notes",
      owner: "Ana",
    },
    {
      state: "joined",
      computers: [
        {
          runtimeId: "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
          token: secrets.otherToken,
          workspaceId: ids.workspace,
          workspaceName: "Team notes",
          owner: "Ana",
        },
      ],
    },
  ],
  rejects: [
    { state: "approved", runtimeId: "mac", workspaceId: ids.workspace },
    { state: "denied" },
    { state: "joined", computers: [] },
    { state: "waiting", token: secrets.token },
  ],
});
