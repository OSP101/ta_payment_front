// Memory only: bounded transport history, no form contents or DOM labels.
import { diagnosticPath } from "./diagnosticPath";
import { maskDigits } from "./errorReporting";

export const PROBLEM_EVENT = "coco:problem";
export interface Problem {
  message: string;
  at: string;
  page: string;
  release: string;
  history: unknown[];
  reference?: string;
  error?: { status: number; code?: string };
}
const trail: unknown[] = [];
export function rememberDiagnostic(entry: unknown) {
  trail.push(entry);
  if (trail.length > 12) trail.shift();
}
export function showProblem(message: string, reference?: string, error?: Problem["error"]) {
  if (typeof window === "undefined") return false;
  const problem: Problem = {
    message: maskDigits(message).slice(0, 1000), at: new Date().toISOString(),
    page: diagnosticPath(window.location.pathname),
    release: process.env.NEXT_PUBLIC_APP_VERSION ?? "development",
    history: structuredClone(trail), reference,
    error: error ? { status: error.status, code: error.code ? maskDigits(error.code).slice(0, 120) : undefined } : undefined,
  };
  return !window.dispatchEvent(new CustomEvent(PROBLEM_EVENT, { detail: problem, cancelable: true }));
}
export function reportBody(problem: Problem, description: string): string {
  return `${maskDigits(description).slice(0, 1000)}\n\n${JSON.stringify(problem, null, 2)}`;
}
