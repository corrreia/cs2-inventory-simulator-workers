/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const ApiActionSyncUrl = "/api/action/sync";

export const SyncAction = {
  Add: "add",
  AddFromCache: "add-from-cache",
  Edit: "edit",
  Equip: "equip",
  LoadoutCreate: "loadout-create",
  LoadoutDelete: "loadout-delete",
  LoadoutImportEquipped: "loadout-import-equipped",
  LoadoutPlace: "loadout-place",
  LoadoutRemoveSlot: "loadout-remove-slot",
  LoadoutRename: "loadout-rename",
  LoadoutResetSlot: "loadout-reset-slot",
  LoadoutResetSlotFinish: "loadout-reset-slot-finish",
  LoadoutUse: "loadout-use",
  Remove: "remove",
  RemoveAllItems: "remove-all-items",
  Unequip: "unequip"
} as const;
