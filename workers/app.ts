/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Economy, CS2_ITEMS } from "@ianlucas/cs2-lib";
import { createRequestHandler } from "react-router";
import { loadItemTranslationMap } from "../app/item-translation.server";
import { runWithRequestContext } from "../app/request-context.server";
import { setupTranslation } from "../app/translation.server";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE
);

let initialization: Promise<void> | undefined;

function initialize() {
  initialization ??= (async () => {
    CS2Economy.load({
      items: CS2_ITEMS,
      language: await loadItemTranslationMap("english")
    });
    setupTranslation();
  })().catch((error) => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export default {
  async fetch(request) {
    return runWithRequestContext(async () => {
      await initialize();
      return requestHandler(request);
    });
  }
} satisfies ExportedHandler<Env>;
