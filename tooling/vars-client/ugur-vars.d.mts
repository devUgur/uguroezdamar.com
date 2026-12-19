export const CLIENT_VERSION: number;
export const DEFAULT_API: string;
export const STAGES: readonly string[];
export class VarsError extends Error {}
export interface ReadOptions {
  stage: string;
  project?: string | null;
  api?: string;
  env?: Record<string, string | undefined>;
  path?: string;
  cwd?: string;
}
export function stageOf(word: string | undefined): string | null;
export function apiOf(url?: string): string;
export function projectOf(cwd?: string): string | null;
export function tokenFile(): string;
export function storeToken(input: { api: string; project: string; stage: string; token: string | null; expiresAt?: number | null; path?: string }): string;
export function tokenFor(input: { api: string; project: string | null; stage: string; env?: Record<string, string | undefined>; path?: string }): { token: string; source: string; expiresAt?: number | null } | null;
export function readVariables(options: ReadOptions): Promise<{ project: string; stage: string; variables: Record<string, string> }>;
export function readNames(options: ReadOptions): Promise<{ project: string; stage: string; names: string[] }>;
export function runWith(options: ReadOptions, command: string, args: string[]): Promise<number>;
export function main(argv: string[]): Promise<number>;
export function daysLeft(expiresAt: unknown, now?: number): number | null;
