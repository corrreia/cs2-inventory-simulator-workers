/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2InventoryItem } from "@ianlucas/cs2-lib";
import { useMemo } from "react";
import { getAllPaidItems } from "~/shared/economy-filters";
import {
  createFakeInventoryItem,
  getFreeItemsToDisplay
} from "~/shared/inventory";
import {
  TransformedInventoryItems,
  sortByName,
  sortByQuality,
  sortItems,
  transform
} from "~/shared/inventory-transform";
import {
  Loadout,
  LoadoutTeam,
  getItemGroup,
  getLoadoutItemEquipped,
  isUsableByTeam
} from "~/shared/loadout";
import { matchesSearch } from "~/shared/search";
import { useInventory, useTranslate } from "./app-context";
import {
  useCraftItemFilter,
  useEquipItemFilter
} from "./hooks/use-item-hide-filters";
import { useLoadoutDrag } from "./hooks/use-loadout-drag";
import { InventoryGrid } from "./inventory-grid";
import { InventoryItem } from "./inventory-item";
import type { LoadoutFilter } from "./loadout-items-filter";

const MIN_CATALOG_QUERY_LENGTH = 2;

// Keeps the catalog's uids apart from those of the free items.
const CATALOG_UID_OFFSET = -1_000_000;

/** Not owned yet: placing it adds it to the inventory first. */
export function isCatalogItem({ uid }: CS2InventoryItem) {
  return uid <= CATALOG_UID_OFFSET;
}

export function LoadoutItems({
  filter,
  getDragSourceProps,
  isReadOnly,
  loadout,
  onInspect,
  onSelect,
  query,
  selectedUid,
  sorter,
  team
}: {
  filter: LoadoutFilter;
  getDragSourceProps: ReturnType<typeof useLoadoutDrag>["getDragSourceProps"];
  isReadOnly: boolean;
  loadout?: Loadout;
  onInspect: (uid: number) => void;
  onSelect: (item: CS2InventoryItem) => void;
  query: string;
  selectedUid?: number;
  sorter: string;
  team: LoadoutTeam;
}) {
  const translate = useTranslate();
  const [inventory] = useInventory();
  const isEquippable = useEquipItemFilter();
  const isCraftable = useCraftItemFilter();

  function isListed(item: CS2InventoryItem) {
    const group = getItemGroup(item);
    return (
      group !== undefined &&
      isUsableByTeam(item, team) &&
      isEquippable(item) &&
      (filter.group === "all" || filter.group === group) &&
      (filter.modelKey === "all" || filter.modelKey === item.modelKey) &&
      matchesSearch(item, query)
    );
  }

  const items = useMemo(
    () =>
      sortItems(
        sorter,
        inventory
          .getAll()
          .filter(isListed)
          .map((item) =>
            transform(
              item,
              loadout !== undefined
                ? getLoadoutItemEquipped(loadout, item.uid)
                : {}
            )
          ),
        getFreeItemsToDisplay().filter(({ item }) => isListed(item))
      ),
    [filter, inventory, isEquippable, loadout, query, sorter, team]
  );

  // The whole catalog is thousands of items, so it takes a slot, a filter or a
  // search to list it.
  const isCatalogShown =
    filter.group !== "all" || query.trim().length >= MIN_CATALOG_QUERY_LENGTH;

  const catalog = useMemo(
    () => (isCatalogShown ? getAllPaidItems().filter(isCraftable) : []),
    [isCatalogShown, isCraftable]
  );
  const catalogItems = useMemo(
    () =>
      sortItems(
        sorter,
        catalog
          .map((item) =>
            transform(
              createFakeInventoryItem(item, {
                uid: CATALOG_UID_OFFSET - item.id
              })
            )
          )
          .filter(({ item }) => isListed(item))
          .sort(sortByName)
          .sort(sortByQuality),
        []
      ),
    [catalog, filter, isEquippable, query, sorter, team]
  );

  function renderGrid(items: TransformedInventoryItems, layoutKey: string) {
    return (
      <InventoryGrid
        className="py-4"
        columnGap={20}
        fixedColumns={6}
        items={items}
        layoutKey={layoutKey}
      >
        {({ equipped, item, uid }) => (
          <div
            className="flex justify-center"
            {...(isReadOnly ? {} : getDragSourceProps(item))}
          >
            <InventoryItem
              draggable={!isReadOnly}
              equipped={equipped}
              inspectOnly
              item={item}
              onClick={isReadOnly ? undefined : () => onSelect(item)}
              onInspectItem={onInspect}
              rightClickContextMenu
              selected={selectedUid === uid}
              uid={uid}
            />
          </div>
        )}
      </InventoryGrid>
    );
  }

  return (
    <>
      {renderGrid(items, "loadout")}
      {isCatalogShown ? (
        <>
          <h2 className="font-display border-b border-white/10 px-2 pb-1 text-sm font-bold text-white/80 uppercase">
            {translate("LoadoutCatalog")}
          </h2>
          {renderGrid(catalogItems, "loadout-catalog")}
        </>
      ) : (
        <p className="font-display pb-8 text-center text-sm text-white/60">
          {translate("LoadoutCatalogHint")}
        </p>
      )}
    </>
  );
}
