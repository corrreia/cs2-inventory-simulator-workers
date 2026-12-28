/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2BaseInventoryItem,
  CS2InventoryItem,
  CS2Team,
  ensure
} from "@ianlucas/cs2-lib";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { SyncAction } from "~/data/sync";
import { getLoadoutUrlTeam } from "~/loadout-url";
import { isItemCountable } from "~/shared/economy";
import {
  EDITABLE_ITEM_TYPE,
  addInventoryItem,
  editInventoryItem
} from "~/shared/inventory";
import {
  LoadoutGroup,
  LoadoutSideSlot,
  LoadoutSlot,
  LoadoutTeam,
  canRemoveSlot,
  canResetSlot,
  canResetSlotFinish,
  createDefaultLoadout,
  createLoadoutItem,
  findItemSlot,
  canPlace,
  getEconomyItem,
  getInventoryItemIds,
  getLoadoutItem,
  getSlotGroup,
  isGridSlot,
  isUsableByTeam,
  resolveSideSlot
} from "~/shared/loadout";
import { getDefaultWeapon } from "~/shared/loadout-defaults";
import { range } from "~/shared/number";
import { playSound } from "~/sound.client";
import { useInventory, useRules, useTranslate } from "./app-context";
import { CraftEdit } from "./craft-edit";
import { CraftNew } from "./craft-new";
import { useInspectItem } from "./hooks/use-inspect-item";
import { useEditItemFilter } from "./hooks/use-item-hide-filters";
import { useKeyRelease } from "./hooks/use-key-release";
import { LoadoutDropTarget, useLoadoutDrag } from "./hooks/use-loadout-drag";
import { useLoadouts } from "./hooks/use-loadouts";
import { useSync } from "./hooks/use-sync";
import { InspectInventoryItem } from "./inspect-item";
import type { ItemEditorAttributes } from "./item-editor";
import { LoadoutItemImage } from "./loadout-item-image";
import { LoadoutItems, isCatalogItem } from "./loadout-items";
import { LoadoutFilter, LoadoutItemsFilter } from "./loadout-items-filter";
import { LoadoutSlotMenuEntry } from "./loadout-slot-tile";
import { LoadoutTeamPanel } from "./loadout-team-panel";
import { LoadoutToolbar } from "./loadout-toolbar";
import { Modal, ModalHeader } from "./modal";
import { alert } from "./modal-generic";
import { Presence } from "./presence";

const ALL_ITEMS: LoadoutFilter = { group: "all", modelKey: "all" };

const NONE = "none";

let lastViewed: { id: string; team: LoadoutTeam } | undefined;

export function LoadoutEditor() {
  const translate = useTranslate();
  const [inventory, setInventory] = useInventory();
  const { inventoryItemAllowEdit } = useRules();
  const isItemEditable = useEditItemFilter();
  const sync = useSync();
  const {
    createActive,
    loadouts: userLoadouts,
    place,
    removeSlot,
    resetSlot,
    resetSlotFinish
  } = useLoadouts();
  const [searchParams, setSearchParams] = useSearchParams();
  const id = searchParams.get("id");
  const [fallback, setFallback] = useState(getFallback);
  if (fallback.id !== id) {
    setFallback(getFallback());
  }
  const [defaultLoadout] = useState(createDefaultLoadout);
  const [team, setTeam] = useState(
    () => fallback.team ?? getLoadoutUrlTeam(searchParams)
  );
  const [filter, setFilter] = useState(ALL_ITEMS);
  const [sorter, setSorter] = useState("newest");
  const [query, setQuery] = useState("");
  // The slot that was clicked, where the next item that fits it goes.
  const [target, setTarget] = useState<LoadoutSlot>();
  // An item from the catalog being crafted, or one from a slot being edited.
  const [editing, setEditing] = useState<CS2InventoryItem>();
  const [selected, setSelected] = useState<CS2InventoryItem>();
  const [dropped, setDropped] = useState<{
    key: number;
    slots: LoadoutSlot[];
    team: LoadoutTeam;
  }>();
  const { drag, getDragSourceProps, setGhost } = useLoadoutDrag(
    handleDrop,
    scrollToStage
  );
  const itemsRef = useRef<HTMLDivElement>(null);
  const [itemsScroll, setItemsScroll] = useState(0);
  const { closeInspectItem, handleInspectItem, inspectItem } = useInspectItem();
  const activeItem = drag?.item ?? selected;
  const selectedLoadout = findLoadout();
  const loadout = selectedLoadout?.loadout ?? defaultLoadout;
  // Without any loadout yet, the first item placed creates one.
  const canCreate = userLoadouts?.loadouts.length === 0;
  const isReadOnly = selectedLoadout === undefined && !canCreate;
  // Guests can look around, but without an account nothing is placed.
  const isDimmed = isReadOnly && userLoadouts !== undefined;

  useKeyRelease("Escape", () => {
    // Escape closes the inspect modal instead, keeping the selection.
    if (inspectItem === undefined && editing === undefined) {
      setSelected(undefined);
      setTarget(undefined);
    }
  });

  useEffect(() => {
    lastViewed =
      selectedLoadout !== undefined
        ? { id: selectedLoadout.id, team }
        : undefined;
  }, [selectedLoadout, team]);

  // The loadout takes the whole screen and the items are below it, so picking
  // a slot goes down to them and placing one comes back up.
  function scrollToItems() {
    setItemsScroll((count) => count + 1);
  }

  function scrollToStage() {
    window.scrollTo({ behavior: "smooth", top: 0 });
  }

  // The grids set their own scroll when they mount, which would stop this one
  // if it started before them.
  useEffect(() => {
    if (itemsScroll === 0) {
      return;
    }
    const frame = requestAnimationFrame(() =>
      itemsRef.current?.scrollIntoView({ behavior: "smooth" })
    );
    return () => cancelAnimationFrame(frame);
  }, [itemsScroll]);

  function getFallback() {
    const remembered =
      id === null &&
      userLoadouts?.loadouts.some((loadout) => loadout.id === lastViewed?.id)
        ? lastViewed
        : undefined;
    return {
      id,
      loadoutId: remembered?.id ?? userLoadouts?.activeLoadoutId,
      team: remembered?.team
    };
  }

  function findLoadout() {
    const loadouts = userLoadouts?.loadouts ?? [];
    return (
      loadouts.find((loadout) => loadout.id === id) ??
      (id !== NONE
        ? (loadouts.find((loadout) => loadout.id === fallback.loadoutId) ??
          loadouts[0])
        : undefined)
    );
  }

  function selectLoadout(id?: string) {
    setSearchParams({ id: id ?? NONE }, { preventScrollReset: true });
  }

  function commit(slot: LoadoutSlot, placement: ReturnType<typeof place>) {
    if (placement !== undefined) {
      setDropped({
        key: Date.now(),
        slots:
          placement.swappedSlot !== undefined
            ? [slot, placement.swappedSlot]
            : [slot],
        team
      });
    }
    return placement;
  }

  function placeItem(item: CS2InventoryItem, slot?: LoadoutSlot) {
    playSound("inventory_item_putdown");
    scrollToStage();
    if (isReadOnly || slot === undefined || !canPlace(team, slot, item)) {
      return;
    }
    const current =
      selectedLoadout ?? createActive(`${translate("HeaderLoadoutLabel")} 1`);
    if (
      commit(slot, place(current, team, slot, createLoadoutItem(item))) !==
      undefined
    ) {
      setSelected(undefined);
    }
  }

  // Where an item goes without saying it: the clicked slot, the only one of its
  // kind, or the one that has its weapon.
  function findTargetSlot(item: CS2InventoryItem) {
    return target !== undefined && canPlace(team, target, item)
      ? target
      : (resolveSideSlot(team, item) ??
          findItemSlot(loadout, inventory, team, item));
  }

  function craftItem(
    item: CS2InventoryItem,
    slot: LoadoutSlot | undefined,
    {
      souvenir,
      statTrak,
      quantity = 1,
      ...attributes
    }: Partial<ItemEditorAttributes>
  ) {
    if (inventory.isFull()) {
      alert({
        bodyText: translate("HeaderCraftInventoryFull"),
        closeText: translate("GenericOK"),
        titleText: item.name
      });
      return;
    }
    const inventoryItem = {
      ...attributes,
      id: item.id,
      souvenir: souvenir ? (true as const) : undefined,
      statTrak: statTrak ? (0 as const) : undefined
    } satisfies CS2BaseInventoryItem;
    const previousIds = getInventoryItemIds(inventory);
    range(isItemCountable(item) ? quantity : 1).forEach(() => {
      setInventory(addInventoryItem(inventory, inventoryItem));
      sync({ type: SyncAction.Add, item: inventoryItem });
    });
    const added = ensure(
      inventory.getAll().find(({ uid }) => !previousIds.has(uid))
    );
    if (slot !== undefined) {
      placeItem(added, slot);
    } else {
      // Its weapon isn't in the loadout, so it takes a click to say which one
      // it replaces.
      setSelected(added);
      scrollToStage();
    }
  }

  function handleSubmitEditor(attributes: ItemEditorAttributes) {
    const item = ensure(editing);
    setEditing(undefined);
    playSound("inventory_new_item_accept");
    if (isCatalogItem(item)) {
      craftItem(item, findTargetSlot(item), attributes);
    } else {
      setInventory(editInventoryItem(inventory, item.uid, attributes));
      sync({ type: SyncAction.Edit, uid: item.uid, attributes });
    }
  }

  function handleSelectItem(item: CS2InventoryItem) {
    if (isCatalogItem(item)) {
      setSelected(undefined);
      setEditing(item);
    } else if (target !== undefined && canPlace(team, target, item)) {
      placeItem(item, target);
    } else {
      setSelected(selected?.uid === item.uid ? undefined : item);
      scrollToStage();
    }
  }

  function handleDrop(item: CS2InventoryItem, target?: LoadoutDropTarget) {
    if (target?.team !== team) {
      return;
    }
    const slot = target.slot ?? resolveSideSlot(team, item);
    if (!isCatalogItem(item)) {
      placeItem(item, slot);
    } else if (slot !== undefined && canPlace(team, slot, item)) {
      craftItem(item, slot, {});
    }
  }

  function changeFilter(value: LoadoutFilter) {
    setFilter(value);
    setTarget(undefined);
    if (value.group === "c4" && team === CS2Team.CT) {
      setTeam(CS2Team.T);
    }
  }

  function changeTeam(value: LoadoutTeam) {
    setTeam(value);
    setTarget(undefined);
    if (filter.group === "c4" && value === CS2Team.CT) {
      setFilter(ALL_ITEMS);
    } else if (
      filter.modelKey !== "all" &&
      !isUsableByTeam(getDefaultWeapon(filter.modelKey), value)
    ) {
      setFilter({ group: filter.group, modelKey: "all" });
    }
  }

  function handleClickTitle(group: LoadoutGroup) {
    if (filter.group !== group) {
      changeFilter({ group, modelKey: "all" });
      scrollToItems();
    } else if (filter.modelKey !== "all") {
      changeFilter({ group, modelKey: "all" });
      scrollToItems();
    } else {
      changeFilter(ALL_ITEMS);
    }
  }

  function handleClickArea(areaTeam: LoadoutTeam) {
    if (areaTeam !== team) {
      changeTeam(areaTeam);
    } else if (selected !== undefined) {
      placeItem(selected, resolveSideSlot(team, selected));
    }
  }

  function handleClickSideSlot(areaTeam: LoadoutTeam, slot: LoadoutSideSlot) {
    if (areaTeam !== team || selected !== undefined) {
      handleClickArea(areaTeam);
    } else {
      changeFilter({ group: getSlotGroup(slot), modelKey: "all" });
      setTarget(slot);
      scrollToItems();
    }
  }

  function handleClickSlot(slot: LoadoutSlot) {
    if (selected !== undefined) {
      placeItem(selected, slot);
      return;
    }
    const group = getSlotGroup(slot);
    const modelKey = ensure(
      getEconomyItem(inventory, ensure(getLoadoutItem(loadout, team, slot)))
        .modelKey
    );
    changeFilter(
      filter.group === group && filter.modelKey === modelKey
        ? { group, modelKey: "all" }
        : { group, modelKey }
    );
    setTarget(slot);
    scrollToItems();
  }

  function getSlotMenu(slot: LoadoutSlot): LoadoutSlotMenuEntry[] {
    if (selectedLoadout === undefined) {
      return [];
    }
    const placed = getLoadoutItem(loadout, team, slot);
    const item =
      placed?.type === "inventory" ? inventory.get(placed.uid) : undefined;
    return [
      {
        condition: item !== undefined,
        label: translate("InventoryItemInspect"),
        onClick: () => handleInspectItem(ensure(item).uid)
      },
      {
        condition:
          item !== undefined &&
          inventoryItemAllowEdit &&
          EDITABLE_ITEM_TYPE.includes(item.type) &&
          isItemEditable(item),
        label: translate("InventoryItemEdit"),
        onClick: () => setEditing(item)
      },
      {
        condition: canResetSlot(loadout, inventory, team, slot),
        label: translate(
          isGridSlot(slot)
            ? "LoadoutResetToDefaultWeapon"
            : "LoadoutResetToDefault"
        ),
        onClick: () => commit(slot, resetSlot(selectedLoadout, team, slot))
      },
      {
        condition: canResetSlotFinish(loadout, team, slot),
        label: translate("LoadoutResetToDefaultFinish"),
        onClick: () =>
          commit(slot, resetSlotFinish(selectedLoadout, team, slot))
      },
      {
        condition: canRemoveSlot(loadout, team, slot),
        label: translate("LoadoutUnequip"),
        onClick: () => removeSlot(selectedLoadout, slot)
      }
    ].filter(({ condition }) => condition);
  }

  return (
    <div className="select-none">
      <LoadoutToolbar onSelect={selectLoadout} selected={selectedLoadout} />
      <div className="flex gap-2 p-2 lg:hidden">
        {[CS2Team.CT, CS2Team.T].map((value) => (
          <button
            className={clsx(
              "font-display flex-1 rounded-sm py-1.5 font-bold italic transition-colors",
              value !== team
                ? "bg-black/40 text-white/60"
                : value === CS2Team.CT
                  ? "bg-ct text-black"
                  : "bg-t text-black"
            )}
            key={value}
            onClick={() => changeTeam(value)}
          >
            {translate(
              value === CS2Team.CT ? "LoadoutEquipCT" : "LoadoutEquipT"
            )}
          </button>
        ))}
      </div>
      {/* Fills what the header, the toolbar and the filter leave. */}
      <div className="border-b border-white/10 bg-linear-to-b from-transparent to-black/25 lg:h-[calc(100dvh-var(--header-height,4rem)-6rem)] lg:min-h-130">
        <div
          className={clsx(
            "relative m-auto h-full max-w-[160rem] transition-opacity",
            isDimmed && "pointer-events-none opacity-50"
          )}
        >
          {[CS2Team.CT, CS2Team.T].map((value) => (
            <LoadoutTeamPanel
              activeItem={activeItem}
              dragTarget={drag?.target}
              dropped={dropped}
              filter={filter}
              getSlotMenu={getSlotMenu}
              isDragging={drag !== undefined}
              isSelected={value === team}
              key={value}
              loadout={loadout}
              onClickArea={() => handleClickArea(value)}
              onClickSideSlot={(slot) => handleClickSideSlot(value, slot)}
              onClickSlot={handleClickSlot}
              onClickTitle={handleClickTitle}
              team={value}
            />
          ))}
        </div>
      </div>
      <div className="scroll-mt-(--header-height)" ref={itemsRef} />
      <div className="sticky top-(--header-height) z-10 border-b border-white/10 bg-black/25 backdrop-blur-md">
        <div className="w-page m-auto">
          <LoadoutItemsFilter
            filter={filter}
            onChangeFilter={changeFilter}
            onChangeQuery={setQuery}
            onChangeSorter={setSorter}
            query={query}
            sorter={sorter}
            team={team}
          />
        </div>
      </div>
      <div className="w-page m-auto min-h-[calc(100dvh-var(--header-height,4rem)-4rem)]">
        <LoadoutItems
          filter={filter}
          getDragSourceProps={getDragSourceProps}
          isReadOnly={isReadOnly}
          loadout={selectedLoadout?.loadout}
          onInspect={handleInspectItem}
          onSelect={handleSelectItem}
          query={query}
          selectedUid={selected?.uid}
          sorter={sorter}
          team={team}
        />
      </div>
      {drag !== undefined && (
        <div
          className="pointer-events-none fixed top-0 left-0 z-50"
          ref={setGhost}
        >
          <LoadoutItemImage
            className="animate-loadout-drag-start aspect-256/192 w-31 -translate-x-1/2 -translate-y-1/4"
            item={drag.item}
          />
        </div>
      )}
      {editing !== undefined && (
        <Modal className="w-fit">
          <ModalHeader
            onClose={() => setEditing(undefined)}
            title={editing.name}
          />
          {isCatalogItem(editing) ? (
            <CraftNew
              item={editing}
              onClose={() => setEditing(undefined)}
              onSubmit={handleSubmitEditor}
            />
          ) : (
            <CraftEdit
              item={editing}
              onClose={() => setEditing(undefined)}
              onSubmit={handleSubmitEditor}
            />
          )}
        </Modal>
      )}
      <Presence present={inspectItem !== undefined}>
        {inspectItem !== undefined ? (
          <InspectInventoryItem {...inspectItem} onClose={closeInspectItem} />
        ) : null}
      </Presence>
    </div>
  );
}
