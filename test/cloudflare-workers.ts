/* Test-only stand-in for the cloudflare:workers runtime module. */

export const env = {} as Env;

export function waitUntil(promise: Promise<unknown>) {
  void promise;
}
