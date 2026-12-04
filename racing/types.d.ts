export type Boat = ReturnType<typeof import("./assets/course.js").spawn>;
export type Controls = typeof import("./assets/course.js").neutral;
export interface Person {
  id: string;
  name: string;
  class: string | null;
}
export interface Rider extends Person {
  state: Boat;
  ready: boolean;
  away: number | null;
  seq: number;
  input: Controls;
  left?: boolean;
  retired?: boolean;
  time?: number;
}
export interface Room {
  id: string;
  host?: string;
  phase: "lobby" | "countdown" | "race" | "results";
  seed: number;
  riders: Rider[];
  tick: number;
  start?: number;
  first?: number;
}
export type SnapshotRider = Omit<Rider, "away" | "input"> & { connected: boolean };
export type Snapshot = Omit<Room, "riders"> & { now: number; riders: SnapshotRider[] };
export type DisplayRider = Person & Pick<Rider, "state" | "retired" | "time">;
