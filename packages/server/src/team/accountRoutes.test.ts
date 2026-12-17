import assert from "node:assert/strict";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { mock, test } from "node:test";
import {
  joinedTab,
  owner,
  setupCodeOf,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";

const wrong = { email: owner.email, password: "wrong password" };
const right = { email: owner.email, password: owner.password };

async function signIn(
  team: TestTeam,
  body: { email: string; password: string },
  from: string | null = null,
): Promise<number> {
  const response = await fetch(`${team.url}/api/sign-in`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(from === null ? {} : { "X-Forwarded-For": `10.0.0.9, ${from}` }),
    },
    body: JSON.stringify(body),
  });
  return response.status;
}

async function times(
  count: number,
  attempt: () => Promise<number>,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let at = 0; at < count; at += 1) statuses.push(await attempt());
  return statuses;
}

test("someone else's failed sign-ins do not lock the owner out", async () => {
  const team = await startTestTeam();
  await signUpOwner(team);
  await times(11, () =>
    signIn(team, { email: "nobody@example.com", password: "guess" }),
  );
  assert.equal(await signIn(team, right), 200);
  assert.deepEqual(await times(12, () => signIn(team, right)), [
    ...Array.from({ length: 12 }, () => 200),
  ]);
});

test("behind a trusted proxy each client's failures count apart", async () => {
  const team = await startTestTeam({ trustedProxy: "127.0.0.1" });
  await signUpOwner(team);
  const attacker = await times(11, () => signIn(team, wrong, "203.0.113.1"));
  assert.deepEqual(attacker.slice(-2), [401, 429]);
  assert.equal(await signIn(team, right, "203.0.113.2"), 200);
  const direct = await startTestTeam();
  await signUpOwner(direct);
  const spoofed = await times(11, () =>
    signIn(direct, wrong, `203.0.113.${String(Math.random()).slice(2, 5)}`),
  );
  assert.deepEqual(spoofed.slice(-2), [401, 429]);
});

test("behind a platform's client address header each real client counts apart", async () => {
  const team = await startTestTeam({ clientIpHeader: "Fly-Client-IP" });
  await signUpOwner(team);
  const as = (client: string, forged: string) => () =>
    fetch(`${team.url}/api/sign-in`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Fly-Client-IP": client,
        "X-Forwarded-For": `${forged}, ${client}`,
      },
      body: JSON.stringify(wrong),
    }).then((response) => response.status);
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    statuses.push(await as("203.0.113.1", `198.51.100.${String(attempt)}`)());
  }
  assert.deepEqual(statuses.slice(-2), [401, 429]);
  assert.equal(await as("203.0.113.2", "198.51.100.1")(), 401);
  assert.equal(await signIn(team, right), 200);
});

test("a server refuses to trust both a proxy address and a client header", async () => {
  await assert.rejects(
    startTestTeam({ trustedProxy: "127.0.0.1", clientIpHeader: "X-Real-IP" }),
    /CONOTES_TRUSTED_PROXY or CONOTES_CLIENT_IP_HEADER/,
  );
});

test("a server refuses a trusted proxy that is not an IP address", async () => {
  await assert.rejects(
    startTestTeam({ trustedProxy: "caddy" }),
    /CONOTES_TRUSTED_PROXY must be an IP address/,
  );
});

test("a server refuses a client header that clients write themselves", async () => {
  for (const header of ["X-Forwarded-For", "forwarded"]) {
    await assert.rejects(
      startTestTeam({ clientIpHeader: header }),
      /CONOTES_CLIENT_IP_HEADER cannot be/,
    );
  }
});

test("accepting invitations is rate-limited and checks the token first", async () => {
  const team = await startTestTeam();
  await signUpOwner(team);
  const bogus = {
    token: "x".repeat(43),
    account: {
      name: "Eve",
      email: "eve@example.com",
      password: "a long password",
    },
  };
  const replies = await Promise.all(
    Array.from({ length: 40 }, () =>
      team.call("/api/invitations/accept", bogus),
    ),
  );
  const statuses = new Set(replies.map((reply) => reply.status));
  assert.deepEqual([...statuses].sort(), [410, 429]);
});

test("an invitation sent to an email is accepted only for that email", async () => {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, {});
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  ana.send({
    v: 1,
    type: "invitation.create",
    role: "editor",
    email: "ben@example.com",
  });
  const { token } = await ana.next("invitation.created");
  const as = (email: string) =>
    team.call("/api/invitations/accept", {
      token,
      account: { name: "Ben", email, password: "a long password" },
    });
  const other = await as("eve@example.com");
  assert.deepEqual(
    { status: other.status, code: other.body.code },
    { status: 403, code: "forbidden" },
  );
  assert.equal(
    (
      await team.call("/api/sign-in", {
        email: "eve@example.com",
        password: "a long password",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await team.call(
        "/api/invitations/accept",
        { token, account: null },
        cookie,
      )
    ).status,
    403,
  );
  assert.equal((await as("Ben@Example.com")).status, 200);
});

test("a wrong setup code or invitation token never reaches the password hash", async () => {
  const team = await startTestTeam();
  const scrypt = mock.method(crypto, "scrypt");
  syncBuiltinESMExports();
  try {
    const account = {
      name: "Eve",
      email: "eve@example.com",
      password: "a long password",
    };
    assert.equal(
      (await team.call("/api/setup", { ...account, code: "nope" })).status,
      403,
    );
    assert.equal(
      (
        await team.call("/api/invitations/accept", {
          token: "x".repeat(43),
          account,
        })
      ).status,
      410,
    );
    assert.equal(scrypt.mock.callCount(), 0);
    assert.equal(
      (await team.call("/api/setup", { ...owner, code: setupCodeOf(team) }))
        .status,
      200,
    );
    assert.equal(scrypt.mock.callCount(), 1);
  } finally {
    scrypt.mock.restore();
    syncBuiltinESMExports();
  }
});
