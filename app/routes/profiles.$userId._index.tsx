/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { redirect } from "react-router";
import { ClientOnly } from "remix-utils/client-only";
import { DEFAULT_APP_NAME } from "~/app-defaults";
import { Background } from "~/components/background";
import { ProfileInventory } from "~/components/profile-inventory";
import { middleware } from "~/middleware.server";
import {
  inventoryAllowProfile,
  inventoryItemEquipHideModel,
  inventoryItemEquipHideType,
  inventoryMaxItems,
  inventoryStorageUnitMaxItems,
  Rule
} from "~/models/rule.server";
import { getActiveUserLoadout } from "~/models/user-loadout.server";
import { getUserPreference } from "~/models/user-preference.server";
import { getUserBasicData, getUserInventory } from "~/models/user.server";
import type { SeoHandle } from "~/root-seo";
import { safeLoadInventory } from "~/shared/inventory";
import type { Route } from "./+types/profiles.$userId._index";

export const handle: SeoHandle<Route.ComponentProps["loaderData"]> = {
  seo: ({ user }) => ({
    image: user.avatar,
    path: `/profiles/${user.id}`,
    title: user.name
  })
};

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const appName = matches[0].loaderData.rules.appName || DEFAULT_APP_NAME;
  return [{ title: `${loaderData.user.name} - ${appName}` }];
};

export async function loader({
  params: { userId },
  request
}: Route.LoaderArgs) {
  await middleware(request);
  if (!/^\d{17}$/.test(userId)) {
    throw redirect("/");
  }
  const user = await getUserBasicData(userId);
  if (user === undefined || !(await inventoryAllowProfile.for(userId).get())) {
    throw redirect("/");
  }
  const rules = await Rule.getMany(
    {
      inventoryItemEquipHideModel,
      inventoryItemEquipHideType,
      inventoryMaxItems,
      inventoryStorageUnitMaxItems
    },
    userId
  );
  const inventory = safeLoadInventory(await getUserInventory(userId), {
    maxItems: rules.inventoryMaxItems,
    storageUnitMaxItems: rules.inventoryStorageUnitMaxItems
  });
  return {
    background: (await getUserPreference(userId, "background")) ?? null,
    inventory: inventory?.getData() ?? null,
    loadout:
      inventory !== undefined
        ? ((await getActiveUserLoadout(userId, inventory)) ?? null)
        : null,
    rules,
    user: { avatar: user.avatar, id: user.id, name: user.name }
  };
}

export default function Profile({
  loaderData: { background, inventory, loadout, rules, user }
}: Route.ComponentProps) {
  return (
    <>
      <Background background={background} />
      <ClientOnly
        children={() => (
          <ProfileInventory
            inventory={inventory}
            loadout={loadout}
            ownerId={user.id}
            rules={rules}
          />
        )}
      />
    </>
  );
}
