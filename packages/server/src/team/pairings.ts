import { randomBytes } from "node:crypto";
import type { PairingStarted, PairingState } from "@conotes/protocol";
import { newToken } from "../store/database";

export const pairingLifetime = 10 * 60_000;
export const maxPendingPairings = 1000;

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

type Approved = Extract<PairingState, { state: "approved" | "moving" }>;

export interface MovingWorkspace {
  id: string;
  name: string;
}

export interface Pending {
  pairingId: string;
  code: string;
  name: string;
  publicKey: string;
  moving: MovingWorkspace | null;
  expiresAt: number;
  approved: Approved | null;
}

function newCode(): string {
  const letters = [...randomBytes(8)].map((byte) => alphabet[byte % 32]);
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
}

export class Pairings {
  private readonly byId = new Map<string, Pending>();

  constructor(private readonly now: () => number) {}

  start(
    name: string,
    publicKey: string,
    moving: MovingWorkspace | null = null,
  ): PairingStarted | null {
    this.forgetExpired();
    if (this.byId.size >= maxPendingPairings) return null;
    let code = newCode();
    while (this.waiting(code) !== null) code = newCode();
    const pending: Pending = {
      pairingId: newToken(),
      code,
      name,
      publicKey,
      moving,
      expiresAt: this.now() + pairingLifetime,
      approved: null,
    };
    this.byId.set(pending.pairingId, pending);
    return {
      pairingId: pending.pairingId,
      code,
      expiresAt: new Date(pending.expiresAt).toISOString(),
    };
  }

  waiting(code: string): Pending | null {
    this.forgetExpired();
    for (const pending of this.byId.values()) {
      if (pending.code === code && pending.approved === null) return pending;
    }
    return null;
  }

  approve(pending: Pending, approved: Approved): void {
    pending.approved = approved;
  }

  state(pairingId: string): PairingState {
    this.forgetExpired();
    const pending = this.byId.get(pairingId);
    if (pending === undefined) return { state: "expired" };
    if (pending.approved === null) return { state: "waiting" };
    this.byId.delete(pairingId);
    return pending.approved;
  }

  private forgetExpired(): void {
    const now = this.now();
    for (const [id, pending] of this.byId) {
      if (pending.expiresAt <= now) this.byId.delete(id);
    }
  }
}
