export const seed = Number(process.env.FC_SEED ?? 1);
export const numRuns = Number(process.env.PBT_RUNS ?? 200);
if (!Number.isInteger(seed) || seed < -2147483648 || seed > 2147483647) throw Error('FC_SEED must be a signed 32-bit integer.');
if (!Number.isSafeInteger(numRuns) || numRuns <= 0) throw Error('PBT_RUNS must be a positive safe integer.');
export const propertyOptions = { seed, numRuns, path: process.env.FC_PATH };
