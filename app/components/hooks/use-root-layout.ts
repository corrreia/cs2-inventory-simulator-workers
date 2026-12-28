/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMatches, useRouteLoaderData } from "react-router";
import type { loader as profileLoader } from "~/routes/profiles.$userId._index";

const INVENTORY_ROUTES = ["routes/inventory._index", "routes/craft._index"];

export function useRootLayout(): {
  background: boolean;
  /** What stays on screen, below the modals of routes such as settings. */
  page?: "inventory" | "loadout";
  profile?: { avatar: string; name: string };
} {
  const profile = useRouteLoaderData<typeof profileLoader>(
    "routes/profiles.$userId._index"
  )?.user;
  // Profiles render the owner's background and inventory instead.
  const isProfile = profile !== undefined;
  const matches = useMatches();
  const isInventory = matches.some(({ id }) => INVENTORY_ROUTES.includes(id));
  const isSkins = matches.some(({ id }) => id === "routes/skins._index");

  return {
    background: !isProfile,
    page:
      isProfile || isSkins ? undefined : isInventory ? "inventory" : "loadout",
    profile
  };
}
