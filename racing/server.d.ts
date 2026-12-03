import type { Express, RequestHandler } from "express";
import type { Store } from "express-session";
import type { Pool } from "../src/db.js";
export const riderSql: string;
export function installRacing(
  app: Express,
  pool: Pool,
  config: { origin: string },
  sessions: RequestHandler,
  store: Store,
  authenticated: RequestHandler,
): void;
