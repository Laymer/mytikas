import { assert, configureGlobal, type IProperty, type Parameters } from "fast-check";

function integerOption(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} through ${max}.`);
  }
  return value;
}

const seed = integerOption("FC_SEED", 1, -2147483648, 2147483647);
const numRuns = integerOption("PBT_RUNS", 100, 1, Number.MAX_SAFE_INTEGER);
configureGlobal({ seed, numRuns });

// A shrink path belongs to one property. Replay it with the Node test name filter.
export function checkProperty<T>(property: IProperty<T>, options: Parameters<T> = {}) {
  assert(property, { ...options, path: process.env.FC_PATH });
}
