import { resolve } from "node:path";
import type { SignInMethod } from "./agentHost";
import type { AgentProblem } from "./agentStates";
import type { SignIns } from "./signIns";

interface OnThisComputer {
  known: Map<string, AgentProblem>;
  methods: Map<string, SignInMethod[]>;
  runners: Set<AgentProblems>;
}

const computers = new Map<string, OnThisComputer>();

function computerAt(home: string): OnThisComputer {
  const key = resolve(home);
  const computer = computers.get(key) ?? {
    known: new Map(),
    methods: new Map(),
    runners: new Set(),
  };
  computers.set(key, computer);
  return computer;
}

export interface AgentProblemsOptions {
  home: string;
  changed: () => void;
  signIns: () => Pick<SignIns, "changedElsewhere">;
  nameOf: (agent: string) => string;
}

export class AgentProblems {
  private readonly computer: OnThisComputer;

  constructor(private readonly options: AgentProblemsOptions) {
    this.computer = computerAt(options.home);
    this.computer.runners.add(this);
  }

  get known(): ReadonlyMap<string, AgentProblem> {
    return this.computer.known;
  }

  get methods(): Map<string, SignInMethod[]> {
    return this.computer.methods;
  }

  set(agent: string, problem: AgentProblem | null): void {
    this.keep(agent, problem);
    this.options.changed();
  }

  signedIn(agent: string): void {
    if (this.signedOut(agent)) this.keep(agent, null);
  }

  needsSignIn(agent: string): boolean {
    if (this.signedOut(agent)) return false;
    const fromTheWeb = (this.methods.get(agent) ?? []).length > 0;
    this.set(
      agent,
      fromTheWeb
        ? { state: "needs-sign-in" }
        : {
            state: "needs-sign-in",
            message: `Sign in to ${this.options.nameOf(agent)} in a terminal on this computer, then try again`,
          },
    );
    return true;
  }

  reported(agent: string, state: string): void {
    if (state === "unauthenticated") {
      this.needsSignIn(agent);
    } else if (
      (state === "authenticated" || state === "not_required") &&
      this.signedOut(agent)
    ) {
      this.set(agent, null);
    }
  }

  started(agent: string): void {
    const problem = this.known.get(agent);
    if (problem !== undefined && problem.state !== "installing") {
      this.set(agent, null);
    }
  }

  close(): void {
    const { runners } = this.computer;
    runners.delete(this);
    const key = resolve(this.options.home);
    if (runners.size === 0 && computers.get(key) === this.computer)
      computers.delete(key);
  }

  private signedOut(agent: string): boolean {
    return this.known.get(agent)?.state === "needs-sign-in";
  }

  private keep(agent: string, problem: AgentProblem | null): void {
    if (problem === null) this.computer.known.delete(agent);
    else this.computer.known.set(agent, problem);
    for (const { options } of this.computer.runners) {
      if (options === this.options) continue;
      options.signIns().changedElsewhere(agent, this.signedOut(agent));
      options.changed();
    }
  }
}
