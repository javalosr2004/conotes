import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";

export function testExamples(
  name: string,
  schema: z.ZodType,
  examples: { accepts: readonly unknown[]; rejects: readonly unknown[] },
): void {
  test(`${name} accepts its examples`, () => {
    assert.ok(examples.accepts.length > 0);
    for (const example of examples.accepts) {
      const result = schema.safeParse(example);
      assert.ok(result.success, JSON.stringify({ example, result }));
    }
  });
  test(`${name} rejects malformed input`, () => {
    assert.ok(examples.rejects.length > 0);
    for (const example of examples.rejects) {
      assert.equal(
        schema.safeParse(example).success,
        false,
        JSON.stringify(example),
      );
    }
  });
}

export function typesOf(examples: readonly unknown[]): string[] {
  return examples.flatMap((example) => {
    if (typeof example !== "object" || example === null) return [];
    if (!("type" in example) || typeof example.type !== "string") return [];
    return [example.type];
  });
}

export const ids = {
  workspace: "9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11",
  page: "0f8e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f",
  chat: "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d",
  turn: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  thread: "7e8f9a0b-1c2d-4e3f-a4b5-c6d7e8f9a0b1",
  comment: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
  otherTurn: "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a",
  at: "2026-12-15T10:30:00.000Z",
  invitation: "4e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b",
  link: "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
  signInRequest: "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d",
};

export const secrets = {
  token: "03rMqAgEi1UThRXIfsJ9I93VhuevttdrEur-zbwE5os",
  otherToken: "VXXMS4mU1fGGX1rvtuqRa4GjMyQ8wg8tmj8CWZctM3Y",
  publicKey:
    "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEFe9KzI5FwFINKJ2JvL+cqMznamZtNQYTWhd+nnSI4LO19IVAHdPwbR6BhWFFq2opXP031SFpRd9CWaVVQt1iOA==",
};

export const sealed = {
  key: secrets.publicKey,
  iv: "IUK3UvSGjtr24MK3",
  data: "c2stYW50LWV4YW1wbGU=",
};

export const agentChoice = {
  runtimeId: "mac",
  agent: "claude-code",
  model: "opus",
};

export const anchor = {
  quote: "ship in March",
  before: "We plan to ",
  after: ".",
};

export function typesOfOptions(
  options: readonly { shape: { type: { value: string } } }[],
): Set<string> {
  return new Set(options.map((option) => option.shape.type.value));
}
