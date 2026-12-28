/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface LogDetails {
  error?: unknown;
  extra?: Record<string, unknown>;
}

export function logError(message: string, details?: LogDetails) {
  console.error(message, ...toConsoleArgs(details));
}

export function logWarning(message: string, details?: LogDetails) {
  console.warn(message, ...toConsoleArgs(details));
}

function toConsoleArgs({ error, extra }: LogDetails = {}) {
  return [
    ...(extra !== undefined ? [extra] : []),
    ...(error !== undefined ? [error] : [])
  ];
}
