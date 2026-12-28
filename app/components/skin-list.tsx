/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CS2EconomyItem } from "@ianlucas/cs2-lib";
import clsx from "clsx";
import { type CSSProperties, memo, useEffect, useMemo, useRef } from "react";
import type { Skin } from "~/model-viewer/catalog";
import { useTranslate } from "./app-context";

const COLUMNS = 3;

const SkinCard = memo(function SkinCard({
  isSelected,
  label,
  onSelect,
  skin: { item }
}: {
  isSelected: boolean;
  label: string;
  onSelect: (item: CS2EconomyItem) => void;
  skin: Skin;
}) {
  return (
    <button
      aria-current={isSelected}
      className={clsx(
        "flex h-24 cursor-default flex-col overflow-hidden rounded-xs border-b-3 px-1.5 py-1 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-blue-500",
        isSelected
          ? "bg-blue-500/35"
          : "bg-neutral-800/60 hover:bg-neutral-700/70"
      )}
      onClick={() => onSelect(item)}
      style={{ borderColor: item.rarityColor }}
      title={item.name}
      type="button"
    >
      <img
        alt=""
        className="h-13 w-full object-contain"
        decoding="async"
        draggable={false}
        loading="lazy"
        src={item.getImageUrl()}
      />
      <span className="mt-0.5 line-clamp-2 font-sans text-xs/tight">
        {label}
      </span>
    </button>
  );
});

/** The skins grouped under the weapon, glove or team they belong to. */
export function SkinList({
  getGroupLabel,
  onSelect,
  selected,
  skins
}: {
  getGroupLabel: (group: Skin["group"]) => string;
  onSelect: (item: CS2EconomyItem) => void;
  selected: Skin;
  skins: Skin[];
}) {
  const translate = useTranslate();
  const listRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const handleSelect = useRef((item: CS2EconomyItem) =>
    onSelectRef.current(item)
  ).current;
  const groups = useMemo(() => {
    const groups = new Map<string, Skin[]>();
    for (const skin of skins) {
      const label = getGroupLabel(skin.group);
      groups.set(label, [...(groups.get(label) ?? []), skin]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }, [skins]);

  useEffect(() => {
    onSelectRef.current = onSelect;
  });

  useEffect(() => {
    // Only this list: scrollIntoView would move the page as well.
    const list = listRef.current;
    const card = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (list && card && list.scrollHeight > list.clientHeight) {
      list.scrollTop +=
        card.getBoundingClientRect().top -
        list.getBoundingClientRect().top -
        list.clientHeight / 2;
    }
  }, []);

  return (
    <div
      className="min-h-0 flex-1 px-3 pb-4 max-lg:min-h-dvh lg:overflow-y-auto"
      ref={listRef}
    >
      <p aria-live="polite" className="text-sm text-neutral-400">
        {skins.length === 0
          ? translate("SkinsNoResults")
          : translate("SkinsResults", String(skins.length))}
      </p>
      {groups.map(([label, skins]) => (
        // Skipped by the browser while off screen, which needs its height.
        <section
          className="[contain-intrinsic-size:auto_calc(2.5rem+var(--rows)*6.25rem)] [content-visibility:auto]"
          key={label}
          style={
            {
              "--rows": Math.ceil(skins.length / COLUMNS)
            } as CSSProperties
          }
        >
          <h2 className="pt-3 pb-1.5 font-bold">{label}</h2>
          <div className="grid grid-cols-3 gap-1">
            {skins.map((skin) => (
              <SkinCard
                isSelected={skin === selected}
                key={skin.item.id}
                label={skin.finish ?? translate("SkinsUnpainted")}
                onSelect={handleSelect}
                skin={skin}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
