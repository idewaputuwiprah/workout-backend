import type { ProgressRepository } from "../../domain/port/ProgressRepository.ts";
import { DrizzleProgressRepository } from "../persistence/DrizzleProgressRepository.ts";
import { InMemoryProgressRepository } from "../persistence/InMemoryProgressRepository.ts";
import { readEnv } from "./env.ts";

export function createProgressRepository(): ProgressRepository {
  const { databaseUrl } = readEnv();
  if (databaseUrl) {
    return new DrizzleProgressRepository(databaseUrl);
  }
  return new InMemoryProgressRepository();
}
