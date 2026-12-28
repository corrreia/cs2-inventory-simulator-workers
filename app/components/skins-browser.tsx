/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2Economy,
  type CS2EconomyItem,
  CS2ItemType,
  CS2Team
} from "@ianlucas/cs2-lib";
import { useMemo, useState } from "react";
import {
  type Skin,
  SKIN_CATEGORIES,
  filterSkins,
  getSkins
} from "~/model-viewer/catalog";
import type { SystemTranslationTokens } from "~/translation.server";
import { useAppContext, useTranslate } from "./app-context";
import { EditorSelect } from "./editor-select";
import { IconInput } from "./icon-input";
import { Segments } from "./segments";
import { SkinList } from "./skin-list";
import { SkinStage } from "./skin-stage";
import { faMagnifyingGlass } from "@fortawesome/free-solid-svg-icons";

const CATEGORY_LABELS: Record<Skin["category"], SystemTranslationTokens> = {
  [CS2ItemType.Agent]: "InventoryFilterAgents",
  [CS2ItemType.Gloves]: "InventoryFilterGloves",
  [CS2ItemType.Melee]: "SkinsKnives",
  [CS2ItemType.Pet]: "InventoryFilterPets",
  [CS2ItemType.Weapon]: "SkinsWeapons"
};

const FIRST_SKIN_ID = 222;

function getItemFromUrl(): number {
  const id = Number(new URLSearchParams(location.search).get("item"));
  return CS2Economy.items.has(id) ? id : FIRST_SKIN_ID;
}

export function SkinsBrowser() {
  const translate = useTranslate();
  const { items: language } = useAppContext().translation;
  // The names follow the language the economy was last loaded in.
  const skins = useMemo(() => getSkins(), [language]);
  const [selectedId, setSelectedId] = useState(getItemFromUrl);
  const selected =
    skins.find(
      ({ item, phases }) =>
        item.id === selectedId || phases.some(({ id }) => id === selectedId)
    ) ?? skins[0];
  const item =
    selected.phases.find(({ id }) => id === selectedId) ?? selected.item;
  const [category, setCategory] = useState(selected.category);
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");

  function getGroupLabel(group: Skin["group"]): string {
    switch (group) {
      case undefined:
        return translate("InventoryFilterPets");
      case CS2Team.T:
        return translate("InventoryItemTeamT");
      case CS2Team.CT:
        return translate("InventoryItemTeamCT");
      default:
        return String(group);
    }
  }

  const groups = useMemo(
    () =>
      [
        ...new Set(
          skins
            .filter((skin) => skin.category === category)
            .map(({ group }) => group)
        )
      ]
        .filter((group) => group !== undefined)
        .map((group) => ({ label: getGroupLabel(group), value: String(group) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [skins, category]
  );
  const found = useMemo(
    () => filterSkins(skins, { category, group: group || undefined, search }),
    [skins, category, group, search]
  );

  function handleSelect({ id }: CS2EconomyItem) {
    setSelectedId(id);
    // Not a navigation, which would load the user's data again.
    history.replaceState(history.state, "", `/skins?item=${id}`);
  }

  return (
    <main className="font-display flex flex-col text-white lg:h-[calc(100dvh-var(--header-height,4rem))] lg:min-h-130 lg:flex-row">
      <SkinStage
        item={item}
        key={selected.item.id}
        onSelect={handleSelect}
        phases={selected.phases}
      />
      <section className="flex min-h-0 flex-col border-white/10 bg-black/25 backdrop-blur-md max-lg:border-t lg:order-first lg:w-90 lg:border-r xl:w-105">
        <div className="space-y-2 p-3">
          <Segments
            label={translate("EditorType")}
            onChange={(category) => {
              setCategory(category);
              setGroup("");
              setSearch("");
            }}
            options={SKIN_CATEGORIES.map((category) => ({
              label: translate(CATEGORY_LABELS[category]),
              value: category
            }))}
            value={search.trim() === "" ? category : undefined}
          />
          <div className="flex gap-2">
            <IconInput
              icon={faMagnifyingGlass}
              labelStyles="min-w-0 flex-1 rounded-sm"
              onChange={(event) => setSearch(event.target.value)}
              placeholder={translate("CraftSearchPlaceholder")}
              value={search}
            />
            {groups.length > 1 && (
              <EditorSelect
                aria-label={translate("EditorType")}
                className="w-36 rounded-sm bg-neutral-950/40 px-1 outline-hidden focus:ring-2 focus:ring-blue-500/50"
                onChange={(group) => {
                  setGroup(group);
                  setSearch("");
                }}
                options={[
                  { label: translate("InventoryFilterAll"), value: "" },
                  ...groups
                ]}
                styleless
                value={group}
              />
            )}
          </div>
        </div>
        <SkinList
          getGroupLabel={getGroupLabel}
          onSelect={handleSelect}
          selected={selected}
          skins={found}
        />
      </section>
    </main>
  );
}
