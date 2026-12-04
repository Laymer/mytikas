// Functions imported by the racing page from public/common.js.
import type { Person } from "./types.js";
export function $(selector: "canvas"): HTMLCanvasElement;
export function $(selector: string): HTMLElement;
export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K];
export function action(label: string, handler: () => unknown): HTMLButtonElement;
export function message(text: string, success?: boolean): void;
export function api(path: "/api/racing"): Promise<{
  me: Person;
  room?: string;
  rooms: {id: string; host?: string; count: number; ready: number}[];
}>;
export function api(path: "/api/auth/me"): Promise<{user?: {role: string} | null; canRace: boolean; canViewRosters: boolean}>;
export function api(path: "/api/racing/ticket", data: object): Promise<{ticket: string}>;
export function api(path: string, data: object): Promise<{ok?: boolean; ticket?: string}>;
