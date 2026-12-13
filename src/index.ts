import type { Hono } from "hono";
import { createApp } from "./createApp.ts";
import { createProgressRepository } from "./infrastructure/config/database.ts";

const repo = createProgressRepository();
const app: Hono = createApp({ repo });

export default app;
