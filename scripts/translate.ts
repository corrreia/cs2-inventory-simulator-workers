/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2KeyValues, assert } from "@ianlucas/cs2-lib";
import { fail } from "assert";
import { readFileSync, readdirSync, writeFileSync } from "fs";
import { resolve } from "path";
import {
  LOADOUT_USAGE_MODEL_KEYS,
  getLoadoutUsageToken
} from "~/shared/loadout-defaults";

type SystemTranslationByLanguage = Record<string, Record<string, string>>;

process.loadEnvFile?.();
const { CS2_CSGO_PATH } = process.env;

function replace(
  str: string,
  searchValue: string | RegExp,
  replaceValue: string
) {
  const replaced = str.replace(searchValue, replaceValue);
  if (str === replaced) {
    fail(
      `Failed to replace '${searchValue}' with '${replaceValue}' for '${str}'`
    );
  }
  return replaced;
}

// prettier-ignore
const STRINGS_FROM_GAME: Record<string, string | string[] | {
  token: string;
  transform: (value: string, lang: string) => string;
}> = {
  ApplyKeychainHintMoveKeychain: "popup_control_tooltip_move_keychain",
  ApplyKeychainNextPosition: "SFUI_InvUse_Pick_Sticker_slot",
  ApplyKeychainUse: "popup_can_stick_title_keychain",
  ApplyKeychainWarn: "SFUI_InvUse_Warning_use_can_stick_keychain",
  ApplyPatchUse: "popup_can_patch_button",
  ApplyPatchUseOn: { token: "popup_can_stick_desc", transform: (value) => replace(value, /<b>\s?\{s:tool_target_name\}<\/b>/, '') },
  ApplyPatchWarn: "SFUI_InvUse_Warning_use_can_stick_patch",
  ApplyStickerHintMoveSticker: "popup_control_tooltip_move_sticker",
  ApplyStickerHintPanCamera: "laptop_pan_tooltip",
  ApplyStickerHintRotateSticker: "popup_control_tooltip_rotate_sticker",
  ApplyStickerHintRotateWeapon: "popup_control_tooltip_rotate_weapon",
  ApplyStickerHintZoomCamera: "laptop_zoom_tooltip",
  ApplyStickerUse: "popup_can_stick_title_sticker",
  ApplyStickerUseOn: { token: "popup_can_stick_desc", transform: (value) => replace(value, /<b>\s?\{s:tool_target_name\}<\/b>/, '') },
  ApplyStickerWarn: "SFUI_InvUse_Warning_use_can_stick_sticker",
  CategoryAgent: "Type_CustomPlayer",
  CategoryCollectible: "CSGO_Type_Collectible",
  CategoryEquipment: "CSGO_Type_Equipment",
  CategoryGlove: "Type_Hands",
  CategoryGraffiti: "CSGO_Type_Spray",
  CategoryHeavy: "CSGO_Inventory_Weapon_Category_Heavy",
  CategoryKnife: "CSGO_Type_Knife",
  CategoryMusicKit: "CSGO_Type_MusicKit",
  CategoryPistol: "CSGO_Type_Pistol",
  CategoryRifle: "CSGO_Type_Rifle",
  CategorySMG: "CSGO_Type_SMG",
  CharmDetachmentsAvailable: { token: "Attrib_KeychainRemoveTool_Charges", transform: (value) => replace(value, '{d:item_count}', '{1}') },
  CraftBack: "settings_return",
  EditorApply: "settings_apply",
  EditorCancel: "Cancel_Button",
  EditorHighlight: "highlight",
  EditorKeychainEdit: "Button_Edit_nodots",
  EditorKeychains: "inv_nav_keychain",
  EditorKeychainX: "Workshop_Preview_X_Offset",
  EditorKeychainY: "Workshop_Preview_Y_Offset",
  EditorNametag: "ToolType_name",
  EditorPatches: "inv_nav_patches",
  EditorPattern: "Workshop_Preview_Pattern",
  EditorPreview: "SFUI_Store_Preview",
  EditorQuantity: "op_store_column_title_quantity",
  EditorRandom: "SFUI_Map_random",
  EditorReset: "settings_reset",
  EditorSave: "GameUI_Save",
  EditorSouvenir: "tournament",
  EditorSouvenirAutographPlaceholder: "popup_craft_souvenir_player_tooltip",
  EditorSouvenirEdit: "Button_Edit_nodots",
  EditorSouvenirEvent: "major_store_nav_tab_major",
  EditorSouvenirMap: "GameUI_Map",
  EditorSouvenirShuffle: "CSGO_UI_Shuffle",
  EditorSouvenirTeam: "SFUI_TEAM",
  EditorSouvenirTournament: "SFUI_InvTooltip_StickerCategory_Tournament",
  EditorStatTrak: "CSGO_KillEater_Hud",
  EditorStickerEdit: "Button_Edit_nodots",
  EditorStickerRotation: "Workshop_Preview_Rotation",
  EditorStickers: "Inv_Category_sticker",
  EditorStickerX: "Workshop_Preview_X_Offset",
  EditorStickerY: "Workshop_Preview_Y_Offset",
  EditorType: "major_store_filter_section_type",
  EditorTypeNormal: "normal",
  EditorWear: "Workshop_Preview_Wear",
  GenericCancel: "Cancel",
  GenericNo: "GameUI_No",
  GenericOK: "GameUI_OK",
  GenericYes: "GameUI_Yes",
  HeaderLoadoutLabel: "SFUI_InvPanel_Loadout_Title",
  InspectClose: "GameUI_Close",
  InspectViewHighlight: "inv_context_view_highlight_reel",
  InventoryFilterAgents: "LoadoutSlot_customplayer",
  InventoryFilterAll: "Inv_Category_any",
  InventoryFilterAllEquipment: "inv_nav_weapons_all",
  InventoryFilterAlphabetical: "inv_sort_alpha",
  InventoryFilterCollection: "inv_sort_collection",
  InventoryFilterDisplay: "inv_nav_display",
  InventoryFilterEquipment: "inv_nav_equipment",
  InventoryFilterEquipped: "inv_sort_equipped",
  InventoryFilterEverything: "inv_nav_all",
  InventoryFilterGloves: "LoadoutSlot_clothing_hands",
  InventoryFilterGraffiti: "inv_nav_sprays",
  InventoryFilterMedals: "Inv_Category_flair0",
  InventoryFilterMelee: "LoadoutSlot_Melee",
  InventoryFilterMidTier: "LoadoutSlot_SMG",
  InventoryFilterMisc: "LoadoutSlot_Misc",
  InventoryFilterMusicKits: "inv_nav_musickit",
  InventoryFilterNewest: "inv_sort_age",
  InventoryFilterPistols: "LoadoutSlot_Secondary",
  InventoryFilterQuality: "inv_sort_rarity",
  InventoryFilterRifles: "LoadoutSlot_Rifle",
  InventoryFilterSearch: "inv_search_default",
  InventoryFilterType: "inv_sort_type",
  InventoryItemContainsOne: "Econ_Revolving_Loot_List",
  InventoryItemDelete: "Button_Delete",
  InventoryItemDeleteConfirm: "popup_delete_button",
  InventoryItemDeleteConfirmDesc: "popup_delete_desc",
  InventoryItemEdit: "Button_Edit_nodots",
  InventoryItemEquip: "CSGOEcon_Equip",
  InventoryItemExterior: "inv_header_grade",
  InventoryItemInspect: "inv_context_preview",
  InventoryItemInspectFinishCatalog: "SFUI_ItemInfo_FinishCatalog",
  InventoryItemInspectInGame: "CSGO_EconAction_Preview",
  InventoryItemInspectPatternTemplate: "SFUI_ItemInfo_PatternTemplate",
  InventoryItemInspectWearRating: "SFUI_ItemInfo_WearAmount",
  InventoryItemMVPStatTrakCount: ["#KillEaterEventType_OCMVPs", ":"],
  InventoryItemNew: "inv_session_prop_recent",
  InventoryItemRareItem: "Econ_Revolving_Loot_List_Rare_Item",
  InventoryItemRarity: "inv_header_rarity",
  InventoryItemSouvenir: "tournament",
  InventoryItemStatTrak: "CSGO_KillEater_Hud",
  InventoryItemStatTrakCount: ["#KillEaterEventType_Kills", ":"],
  InventoryItemStatTrakDesc: "Attrib_KillEater",
  InventoryItemTeam: "inv_header_team",
  InventoryItemTeamAny: "CSGO_Inventory_Team_Any",
  InventoryItemTeamCT: "CSGO_Inventory_Team_CT",
  InventoryItemTeamT: "CSGO_Inventory_Team_T",
  InventoryItemUnequip: "SFUI_InvContextMenu_Unequip",
  ItemGraffitiChargesRemaining: { token: "Attrib_SpraysRemaining", transform: (value) => replace(value, '%s1', '{1}') },
  ItemRarityAncient: "Rarity_Ancient",
  ItemRarityCommon: "Rarity_Common",
  ItemRarityDefault: "Rarity_Default",
  ItemRarityImmortal: "Rarity_Contraband",
  ItemRarityLegendary: "Rarity_Legendary",
  ItemRarityMythical: "Rarity_Mythical",
  ItemRarityNameAgent: "Type_CustomPlayer",
  ItemRarityNameC4: "CSGO_Type_C4",
  ItemRarityNameCharm: "CSGO_Tool_Keychain",
  ItemRarityNameCollectible: "CSGO_Type_Collectible",
  ItemRarityNameContainer: "CSGO_Type_WeaponCase",
  ItemRarityNameContract: "CSGO_Type_Recipe",
  ItemRarityNameEquipment: "CSGO_Type_Equipment",
  ItemRarityNameGloves: "Type_Hands",
  ItemRarityNameGraffiti: "CSGO_Type_Spray",
  ItemRarityNameKey: "CSGO_Tool_WeaponCase_KeyTag",
  ItemRarityNameKnife: "CSGO_Type_Knife",
  ItemRarityNameMachinegun: "CSGO_Type_Machinegun",
  ItemRarityNameMusicKit: "CSGO_Type_MusicKit",
  ItemRarityNamePatch: "CSGO_Tool_Patch",
  ItemRarityNamePistol: "CSGO_Type_Pistol",
  ItemRarityNameRifle: "CSGO_Type_Rifle",
  ItemRarityNameShotgun: "CSGO_Type_Shotgun",
  ItemRarityNameSMG: "CSGO_Type_SMG",
  ItemRarityNameSniperRifle: "CSGO_Type_SniperRifle",
  ItemRarityNameSticker: "CSGO_Tool_Sticker",
  ItemRarityNameTool: "CSGO_Type_Tool",
  ItemRarityRare: "Rarity_Rare",
  ItemRarityUncommon: "Rarity_Uncommon",
  ItemSealedGraffiti: "CSGO_Tool_Spray",
  ItemSealedGraffitiDesc: { token: "CSGO_Tool_Spray_Desc", transform: (value) => value.replace(/<\/?b>/g, '') },
  ItemWeaponRarityAncient: "Rarity_Ancient_Weapon",
  ItemWeaponRarityCommon: "Rarity_Common_Weapon",
  ItemWeaponRarityDefault: "Rarity_Default_Weapon",
  ItemWeaponRarityImmortal: "Rarity_Contraband_Weapon",
  ItemWeaponRarityLegendary: "Rarity_Legendary_Weapon",
  ItemWeaponRarityMythical: "Rarity_Mythical_Weapon",
  ItemWeaponRarityRare: "Rarity_Rare_Weapon",
  ItemWeaponRarityUncommon: "Rarity_Uncommon_Weapon",
  ItemWearBS: "SFUI_InvTooltip_Wear_Amount_4",
  ItemWearFN: "SFUI_InvTooltip_Wear_Amount_0",
  ItemWearFT: "SFUI_InvTooltip_Wear_Amount_2",
  ItemWearMW: "SFUI_InvTooltip_Wear_Amount_1",
  ItemWearWW: "SFUI_InvTooltip_Wear_Amount_3",
  LoadoutAllMidTier: "inv_filter_all_smg",
  LoadoutAllOtherPistols: "inv_filter_all_secondary",
  LoadoutAllRifles: "inv_filter_all_rifle",
  LoadoutAllStartingPistols: "inv_filter_all_secondary0",
  LoadoutAssaultSuit: "SFUI_WPNHUD_ASSAULTSUIT",
  LoadoutClearFilters: "loadout_clear_filters",
  LoadoutCurrentlyEquipped: "SFUI_spray_equipped",
  LoadoutDefuser: "SFUI_WPNHUD_DEFUSER",
  LoadoutEquipCT: "loadout_equip_ct",
  LoadoutEquipT: "loadout_equip_t",
  LoadoutGroupAgents: "LoadoutSlot_customplayer",
  LoadoutGroupAll: "LoadoutSlot_All",
  LoadoutGroupC4: "LoadoutSlot_C4",
  LoadoutGroupDisplay: "LoadoutSlot_Flair",
  LoadoutGroupEquipment: "LoadoutSlot_Equipment",
  LoadoutGroupGloves: "LoadoutSlot_clothing",
  LoadoutGroupGraffiti: "LoadoutSlot_Spray",
  LoadoutGroupGrenades: "LoadoutSlot_Grenade",
  LoadoutGroupMelee: "LoadoutSlot_Melee",
  LoadoutGroupMidTier: "LoadoutSlot_SMG",
  LoadoutGroupMusicKit: "LoadoutSlot_MusicKit",
  LoadoutGroupOtherPistols: "LoadoutSlot_Other_Secondary",
  LoadoutGroupRifles: "LoadoutSlot_Rifle",
  LoadoutGroupStartingPistol: "LoadoutSlot_Default_Secondary",
  LoadoutGroupZeus: "LoadoutSlot_Taser",
  LoadoutKevlar: "SFUI_WPNHUD_KEVLAR",
  LoadoutPrice: { token: "buymenu_money", transform: (value) => replace(value, '{d:r:money}', '{1}') },
  LoadoutResetToDefault: "inv_context_loadout_slot_reset_ct",
  LoadoutResetToDefaultFinish: "inv_context_loadout_slot_reset_finish_ct",
  LoadoutResetToDefaultWeapon: "inv_context_loadout_slot_reset_weapon_ct",
  LoadoutUnequip: "inv_context_unequip",
  PetStageHen: "pet_growth_adult",
  PetStagePullet: "pet_growth_adolescent",
  SettingsAudio: "settings_audio",
  SettingsInventory: "SFUI_InvPanel_Inventory_Title",
  SettingsMasterVolume: "SFUI_Settings_Master_Volume",
  StickerPickerRemove: "Button_Remove",
  ...Object.fromEntries(LOADOUT_USAGE_MODEL_KEYS.map((modelKey) => [getLoadoutUsageToken(modelKey), `csgo_item_usage_desc_${modelKey}`]))
};

assert(CS2_CSGO_PATH, "CS2_CSGO_PATH must be set.");
const CS2_RESOURCE_PATH = resolve(CS2_CSGO_PATH, "resource");
const LANGUAGE_FILE_RE = /csgo_([^._]+)\.txt$/;

function readCsgoLanguage(include?: string[]) {
  const languages = {} as Record<string, Record<string, string>>;
  const files = readdirSync(CS2_RESOURCE_PATH);

  for (const file of files) {
    const matches = file.match(LANGUAGE_FILE_RE);
    if (!matches) {
      continue;
    }
    const [, language] = matches;
    if (include !== undefined && !include.includes(language)) {
      continue;
    }
    const contents = readFileSync(resolve(CS2_RESOURCE_PATH, file), "utf-8");
    languages[language] = {};
    const kv = languages[language];
    console.log(`Parsing 'csgo_${language}.txt'...`);
    const parsed = CS2KeyValues.parse<{
      lang: {
        Tokens: { [key: string]: string };
      };
    }>(contents);
    for (const key of Object.keys(parsed.lang.Tokens)) {
      const k = key.toLowerCase();
      assert(
        kv[k] === undefined,
        `Duplicate key for '${k}' on '${language}' language file.`
      );
      kv[k] = parsed.lang.Tokens[key];
    }
  }
  assert(Object.keys(languages).length > 0);
  assert(languages.english !== undefined);
  return languages;
}

function writeTranslationFile(
  lang: string,
  translations: Record<string, Record<string, string>>
) {
  const translation = translations[lang];
  const dist = `app/translations/${lang}.ts`;
  const sortedKeys = Object.keys(translation).sort();
  // prettier-ignore
  writeFileSync(
    resolve(process.cwd(), dist),
`/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

${lang !== 'english' ? 'import { english } from "./english";\n' : ''}
// prettier-ignore
export const ${lang} = {
${lang !== 'english' ? '  ...english,' : ''}
${sortedKeys.map(key => (
`  ${key}: ${STRINGS_FROM_GAME[key] !== undefined ? `/* csgo_${lang}.txt */` : ''}${JSON.stringify(translation[key])}`
)).join(',\n')}
};`);
  console.log(`Wrote '${dist}'`);
}

async function main() {
  const languages = readCsgoLanguage();
  const langs = [
    "english",
    ...Object.keys(languages).filter((key) => key !== "english")
  ];
  const find = (language: (typeof languages)[string], key: string) =>
    language[key.toLowerCase()];
  const systemTranslationByLanguage: SystemTranslationByLanguage = {};
  for (const lang of langs) {
    console.log(`Processing '${lang}'...`);
    const language = languages[lang];
    const translationPath = resolve(
      process.cwd(),
      `app/translations/${lang}.ts`
    );
    systemTranslationByLanguage[lang] = (await import(translationPath))[lang];
    const translationMap = systemTranslationByLanguage[lang];
    for (const [key, value] of Object.entries(STRINGS_FROM_GAME)) {
      if (typeof value === "string") {
        translationMap[key] =
          find(language, value) ?? systemTranslationByLanguage.english[key];
      } else if (Array.isArray(value)) {
        translationMap[key] = value
          .map((token) => {
            if (token.charAt(0) === "#") {
              return (
                find(language, token.substring(1)) ??
                systemTranslationByLanguage.english[key]
              );
            }
            return token;
          })
          .join("");
      } else {
        const { token, transform } = value;
        const translated = find(language, token);
        translationMap[key] =
          translated !== undefined
            ? transform(translated, lang).trim()
            : systemTranslationByLanguage.english[key];
      }
      assert(translationMap[key] !== undefined, `Missing key '${key}'`);
    }
    if (lang !== "english") {
      for (const key of Object.keys(translationMap)) {
        if (
          translationMap[key] === systemTranslationByLanguage.english[key] &&
          !Object.keys(STRINGS_FROM_GAME).includes(key)
        ) {
          delete translationMap[key];
        }
      }
    }
    writeTranslationFile(lang, systemTranslationByLanguage);
  }
}

main();
