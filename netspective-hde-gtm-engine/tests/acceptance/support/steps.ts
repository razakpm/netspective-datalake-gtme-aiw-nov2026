import { knownFailure } from "./owner.js";

/**
 * One asserted step of a scenario (FR-002, FR-021). A failure names the owner, the step id and the title in
 * front of the assertion's expected-versus-actual text. A step registered as a known failure (ticket and
 * expiry in known-failures.json, FR-025) is reported and does not stop the scenario until it expires.
 */
export async function step<T>(
  id: string,
  owner: string,
  title: string,
  fn: () => T | Promise<T>,
): Promise<T | undefined> {
  const decision = knownFailure(`scenarios/${id}`);
  try {
    return await fn();
  } catch (error) {
    if (decision.skip) {
      console.warn(`[acceptance] ${id} ${title}: ${decision.reason}`);
      return undefined;
    }
    if (error instanceof Error) {
      error.message = `[${owner}] step ${id} (${title}): ${error.message}`;
    }
    throw error;
  }
}
