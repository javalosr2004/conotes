import type { AgentProblem } from "./agentStates";

export class AgentProblems {
  readonly known = new Map<string, AgentProblem>();

  constructor(private readonly changed: () => void) {}

  set(agent: string, problem: AgentProblem | null): void {
    if (problem === null) this.known.delete(agent);
    else this.known.set(agent, problem);
    this.changed();
  }

  signedIn(agent: string): void {
    if (this.known.get(agent)?.state === "needs-sign-in") {
      this.known.delete(agent);
    }
  }

  needsSignIn(agent: string, name: string, fromTheWeb: boolean): boolean {
    if (this.known.get(agent)?.state === "needs-sign-in") return false;
    this.set(
      agent,
      fromTheWeb
        ? { state: "needs-sign-in" }
        : {
            state: "needs-sign-in",
            message: `Sign in to ${name} in a terminal on this computer, then try again`,
          },
    );
    return true;
  }

  started(agent: string): void {
    const problem = this.known.get(agent);
    if (problem !== undefined && problem.state !== "installing") {
      this.set(agent, null);
    }
  }
}
