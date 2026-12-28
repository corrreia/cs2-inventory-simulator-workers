/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useNavigate } from "react-router";
import { useEquipItem } from "~/components/hooks/use-equip-item";
import { useInspectItem } from "~/components/hooks/use-inspect-item";
import { useSync } from "~/components/hooks/use-sync";
import { InventoryItem } from "~/components/inventory-item";
import { SyncAction } from "~/data/sync";
import { playSound } from "~/sound.client";
import {
  useInventory,
  useInventoryFilter,
  useInventoryItems,
  usePreferences,
  useTranslate
} from "./app-context";
import { useListenSyncError } from "./hooks/use-sync-state";
import { InfoIcon } from "./info-icon";
import { InspectInventoryItem } from "./inspect-item";
import { InventoryPageGrid } from "./inventory-grid";
import { InventoryLoadoutNotice } from "./inventory-loadout-notice";
import { Presence } from "./presence";

export function Inventory() {
  const translate = useTranslate();
  const sync = useSync();
  const items = useInventoryItems();
  const { filterItems } = useInventoryFilter();
  const { hideFilters } = usePreferences();
  const [inventory, setInventory] = useInventory();
  const navigate = useNavigate();
  const { closeInspectItem, handleInspectItem, inspectItem } = useInspectItem();
  const { equip, unequip, viewInLoadout } = useEquipItem();

  function handleRemove(uid: number) {
    playSound("inventory_item_close");
    setInventory(inventory.remove(uid));
    sync({ type: SyncAction.Remove, uid });
  }

  function handleEdit(uid: number) {
    return navigate(`/craft?uid=${uid}`, { preventScrollReset: true });
  }

  useListenSyncError(closeInspectItem);

  const displayedItems = hideFilters ? items : items.filter(filterItems);

  return (
    <>
      <InventoryLoadoutNotice />
      <InventoryPageGrid items={displayedItems} layoutKey="inventory">
        {(item) => (
          <InventoryItem
            {...item}
            onEdit={handleEdit}
            onEquip={equip}
            onInspectItem={handleInspectItem}
            onRemove={handleRemove}
            onUnequip={unequip}
            onViewInLoadout={viewInLoadout}
          />
        )}
      </InventoryPageGrid>
      {displayedItems.length === 0 && (
        <div className="lg:w-page m-auto flex justify-center select-none">
          <div className="flex w-full items-center justify-center gap-2 bg-linear-to-r from-transparent via-black/30 to-transparent py-1">
            <InfoIcon className="h-4" />
            {translate("InventoryNoItemsToDisplay")}
          </div>
        </div>
      )}
      <Presence present={inspectItem !== undefined}>
        {inspectItem !== undefined ? (
          <InspectInventoryItem {...inspectItem} onClose={closeInspectItem} />
        ) : null}
      </Presence>
    </>
  );
}
