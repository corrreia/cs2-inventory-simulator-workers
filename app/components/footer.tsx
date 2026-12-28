/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DEFAULT_APP_FOOTER_NAME } from "~/app-defaults";
import { useRules } from "./app-context";

const REPOSITORY_URL =
  "https://github.com/corrreia/cs2-inventory-simulator-workers";

export function Footer() {
  const { appFooterName } = useRules();
  const sourceCommit = __SOURCE_COMMIT__;

  return (
    <footer className="my-8 text-center text-sm text-neutral-400 drop-shadow-xs select-none">
      <div>{appFooterName || DEFAULT_APP_FOOTER_NAME}</div>
      <div className="flex items-center justify-center gap-2 text-xs">
        {sourceCommit !== undefined && (
          <>
            <a
              className="transition-all hover:text-blue-500"
              href={`${REPOSITORY_URL}/commit/${sourceCommit}`}
              target="_blank"
            >
              Ver. {sourceCommit.substring(0, 7)}
            </a>
            &middot;
          </>
        )}
        <p>
          Based on{" "}
          <a
            href="https://github.com/ianlucas/cs2-inventory-simulator"
            className="underline hover:text-blue-500"
            target="_blank"
          >
            CS2 Inventory Simulator
          </a>{" "}
          by Ian Lucas
        </p>
      </div>
    </footer>
  );
}
