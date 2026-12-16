import fc from "fast-check";

const fuzzRuns = Number(process.env.FUZZ_RUNS ?? 0);

fc.configureGlobal(fuzzRuns > 0 ? { numRuns: fuzzRuns } : { seed: 20261215 });
