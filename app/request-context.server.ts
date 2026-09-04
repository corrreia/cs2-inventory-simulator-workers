/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AsyncLocalStorage } from "node:async_hooks";

interface RequestContext {
  checkedInventories: Set<string>;
  ruleValues: Map<string, Promise<Map<string, string>>>;
}

const requestContext = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<Value>(callback: () => Value) {
  return requestContext.run(
    { checkedInventories: new Set(), ruleValues: new Map() },
    callback
  );
}

export function getRequestContext() {
  return requestContext.getStore();
}
