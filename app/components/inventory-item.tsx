/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FloatingFocusManager } from "@floating-ui/react";
import {
  CS2_PREVIEW_INSPECTABLE_ITEMS,
  generateInspectLink,
  isCommandInspect
} from "@ianlucas/cs2-lib-inspect";
import { useCopyToClipboard } from "@uidotdev/usehooks";
import clsx from "clsx";
import { ComponentProps } from "react";
import { useInventoryItemFloating } from "~/components/hooks/use-inventory-item-floating";
import { useEditItemFilter } from "~/components/hooks/use-item-hide-filters";
import { useLoadoutItemWarning } from "~/components/hooks/use-loadouts";
import { getInventoryItemShareUrl } from "~/inventory.client";
import { EDITABLE_ITEM_TYPE, INSPECTABLE_ITEM_TYPE } from "~/shared/inventory";
import { TransformedInventoryItem } from "~/shared/inventory-transform";
import type { LoadoutTeam } from "~/shared/loadout";
import { has } from "~/shared/misc";
import { SoundName } from "~/sound-events";
import {
  useEquippedInventory,
  useRules,
  useTranslate,
  useUser
} from "./app-context";
import {
  InventoryItemContextButton,
  InventoryItemContextMenu
} from "./inventory-item-context-menu";
import { getEquipMenu } from "./inventory-item-equip-menu";
import { InventoryItemTile } from "./inventory-item-tile";
import { InventoryItemTooltip } from "./inventory-item-tooltip";
import { confirm } from "./modal-generic";

export function InventoryItem({
  clickSound,
  disableContextMenu,
  disableHover,
  draggable,
  equipped,
  foreign,
  inspectOnly,
  item,
  onClick,
  onEdit,
  onEquip,
  onInspectItem,
  onRemove,
  onUnequip,
  onViewInLoadout,
  rightClickContextMenu,
  selected,
  uid
}: TransformedInventoryItem & {
  clickSound?: SoundName;
  disableContextMenu?: boolean;
  disableHover?: boolean;
  draggable?: boolean;
  /** Not from the user's inventory, e.g. on someone's profile. */
  foreign?: boolean;
  /** Only offers the inspect actions. */
  inspectOnly?: boolean;
  onClick?: (uid: number) => void;
  onEdit?: (uid: number) => void;
  onEquip?: (uid: number, team?: LoadoutTeam) => void;
  onInspectItem?: (uid: number) => void;
  onRemove?: (uid: number) => void;
  onUnequip?: (uid: number, team?: LoadoutTeam) => void;
  onViewInLoadout?: (team?: LoadoutTeam) => void;
  /** Opens the context menu on right-click, leaving left-click to `onClick`. */
  rightClickContextMenu?: boolean;
  selected?: boolean;
}) {
  const [, copyToClipboard] = useCopyToClipboard();
  const translate = useTranslate();
  const getLoadoutItemWarning = useLoadoutItemWarning();
  const {
    inventoryItemAllowEdit,
    inventoryItemAllowInspectInGame,
    inventoryItemAllowShare,
    inventoryItemEquipHideModel,
    inventoryItemEquipHideType
  } = useRules();
  const equippedInventory = useEquippedInventory();
  const user = useUser();
  const isItemEditable = useEditItemFilter();

  const {
    clickContext,
    clickRefs,
    clickStyles,
    getClickFloatingProps,
    getClickReferenceProps,
    getHoverFloatingProps,
    getHoverReferenceProps,
    hoverContext,
    hoverRefs,
    hoverStyles,
    isClickOpen,
    isHoverOpen,
    ref,
    setIsClickOpen,
    setIsHoverOpen
  } = useInventoryItemFloating({ rightClick: rightClickContextMenu });

  const isFreeInventoryItem = uid < 0;

  const isEquippable =
    (item.modelKey === undefined ||
      !inventoryItemEquipHideModel.includes(item.modelKey)) &&
    !inventoryItemEquipHideType.includes(item.type) &&
    !item.isSealed();

  const canInspect =
    INSPECTABLE_ITEM_TYPE.includes(item.type) ||
    item.isChickenEgg() ||
    item.isChickenFeed();
  const canInspectInGame =
    inventoryItemAllowInspectInGame &&
    (CS2_PREVIEW_INSPECTABLE_ITEMS.includes(item.type) || item.isNameTag());
  const canEdit =
    inventoryItemAllowEdit &&
    EDITABLE_ITEM_TYPE.includes(item.type) &&
    isItemEditable(item);
  const canShare = inventoryItemAllowShare && item.isPaintable();

  function close(callBeforeClosing: () => void) {
    return function close() {
      callBeforeClosing();
      setIsClickOpen(false);
      setIsHoverOpen(false);
    };
  }

  async function handleDelete() {
    if (
      await confirm({
        titleText: item.name,
        bodyText: [
          translate("InventoryItemDeleteConfirmDesc"),
          getLoadoutItemWarning(uid)
        ]
          .filter(has)
          .join("\n"),
        cancelText: translate("GenericCancel"),
        confirmText: translate("InventoryItemDeleteConfirm")
      })
    ) {
      onRemove?.(uid);
    }
  }

  function copyInspectLink(setClickLabel: (value: string) => void) {
    const inspectLink = generateInspectLink(item);
    copyToClipboard(inspectLink);
    setClickLabel(
      isCommandInspect(inspectLink)
        ? translate("InventoryItemInspectCopied")
        : translate("InventoryItemInspectURLCopied")
    );
    return inspectLink;
  }

  const inspectInGameMenu: ComponentProps<typeof InventoryItemContextButton>[] =
    [
      {
        condition: canInspectInGame,
        label: translate("InventoryItemInspectInGame"),
        onClick: ({ setClickLabel }) => {
          const inspectLink = copyInspectLink(setClickLabel);
          if (!isCommandInspect(inspectLink)) {
            window.location.assign(inspectLink);
          }
        }
      },
      {
        condition: canInspectInGame,
        label: translate("InventoryItemCopyInspectLink"),
        onClick: ({ setClickLabel }) => copyInspectLink(setClickLabel)
      }
    ];

  const inspectOnlyMenu = [
    {
      condition: canInspect,
      label: translate("InventoryItemInspect"),
      onClick: close(() => onInspectItem?.(uid))
    },
    ...inspectInGameMenu
  ];

  const hasContextMenu =
    !isFreeInventoryItem &&
    !disableContextMenu &&
    (!inspectOnly || inspectOnlyMenu.some(({ condition }) => condition));

  return (
    <>
      <div
        className={clsx(
          "relative w-38.5 transition-all",
          (onClick === undefined || draggable) &&
            "hover:drop-shadow-[0_0_5px_rgba(0,0,0,1)]",
          selected && "drop-shadow-[0_0_5px_rgba(0,0,0,1)]"
        )}
        ref={ref}
        {...getHoverReferenceProps(getClickReferenceProps())}
      >
        <InventoryItemTile
          clickSound={clickSound}
          draggable={draggable}
          equipped={equipped}
          foreign={foreign}
          item={item}
          preview
          selected={selected}
          onClick={
            onClick !== undefined ? close(() => onClick(uid)) : undefined
          }
        />
      </div>
      {hasContextMenu && isClickOpen && (
        <FloatingFocusManager context={clickContext} modal={false}>
          <div
            role="menu"
            className="font-display z-20 w-max min-w-48 rounded-sm bg-neutral-800 py-2 text-sm whitespace-nowrap text-white outline-hidden"
            ref={clickRefs.setFloating}
            style={clickStyles}
            {...getClickFloatingProps()}
          >
            <InventoryItemContextMenu
              menu={
                inspectOnly
                  ? [inspectOnlyMenu]
                  : [
                      inspectOnlyMenu,
                      ...getEquipMenu(
                        isEquippable
                          ? equippedInventory.getEquipOptions(item)
                          : [],
                        {
                          equip: (team) => onEquip?.(uid, team),
                          unequip: (team) => onUnequip?.(uid, team),
                          viewInLoadout: (team) => onViewInLoadout?.(team)
                        }
                      ).map((group) =>
                        group.map(({ label, onClick }) => ({
                          condition: true,
                          label: translate(label),
                          onClick: close(onClick)
                        }))
                      ),
                      [
                        {
                          condition: canEdit,
                          label: translate("InventoryItemEdit"),
                          onClick: close(() => onEdit?.(uid))
                        },
                        {
                          condition: canShare,
                          label: translate("InventoryItemShare"),
                          clickLabel: translate("InventoryItemShareCopied"),
                          onClick: () =>
                            copyToClipboard(
                              getInventoryItemShareUrl(item, user?.id)
                            )
                        },
                        {
                          condition: true,
                          label: translate("InventoryItemDelete"),
                          onClick: close(handleDelete)
                        }
                      ]
                    ]
              }
            />
          </div>
        </FloatingFocusManager>
      )}
      {!isFreeInventoryItem &&
        !disableHover &&
        isHoverOpen &&
        (!hasContextMenu || !isClickOpen) && (
          <FloatingFocusManager context={hoverContext} modal={false}>
            <InventoryItemTooltip
              forwardRef={hoverRefs.setFloating}
              style={hoverStyles}
              {...getHoverFloatingProps()}
              item={item}
            />
          </FloatingFocusManager>
        )}
    </>
  );
}
