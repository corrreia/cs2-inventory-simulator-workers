/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2_MIN_SEED,
  CS2_WEAR_FACTOR,
  type CS2BaseInventoryItem,
  CS2Economy,
  type CS2EconomyItem,
  CS2ItemWear
} from "@ianlucas/cs2-lib";
import { useMemo, useState } from "react";
import type { PetAttribute, PetTrait } from "~/model-viewer/engine/pet";
import type { EnvironmentName } from "~/model-viewer/engine/stage";
import { wearStringMaxLen, wearToString } from "~/shared/economy";
import type { SystemTranslationTokens } from "~/translation.server";
import { useTranslate } from "./app-context";
import { EditorLabel } from "./editor-label";
import { EditorRange } from "./editor-range";
import { EditorStepRangeWithInput } from "./editor-step-range-with-input";
import { EditorToggle } from "./editor-toggle";
import { useItemViewer } from "./hooks/use-item-viewer";
import { ItemImage } from "./item-image";
import { ModelViewer } from "./model-viewer";
import { Segments } from "./segments";

const MAX_KILLS = 999_999;
const STAGE_OPTIONS = { background: true, margin: 1.25, tallMargin: 1.3 };

const ENVIRONMENTS: [EnvironmentName, SystemTranslationTokens][] = [
  ["sky", "SkinsEnvironmentSky"],
  ["studio", "SkinsEnvironmentStudio"],
  ["sunset", "SkinsEnvironmentSunset"]
];

const TRAIT_LABELS: Record<PetTrait, SystemTranslationTokens> = {
  brightness: "SkinsPetBrightness",
  contrast: "SkinsPetContrast",
  featherContrast: "SkinsPetFeatherContrast",
  featherHue: "SkinsPetFeatherHue",
  featherPattern: "SkinsPetFeatherPattern",
  featherSaturation: "SkinsPetFeatherSaturation",
  hue: "SkinsPetHue",
  iridescence: "SkinsPetIridescence",
  saturation: "SkinsPetSaturation",
  speckles: "SkinsPetSpeckles",
  speckleSize: "SkinsPetSpeckleSize",
  speckleX: "SkinsPetSpeckleX",
  speckleY: "SkinsPetSpeckleY"
};

const WEAR_LABELS: Record<CS2ItemWear, SystemTranslationTokens> = {
  [CS2ItemWear.FactoryNew]: "ItemWearFN",
  [CS2ItemWear.MinimalWear]: "ItemWearMW",
  [CS2ItemWear.FieldTested]: "ItemWearFT",
  [CS2ItemWear.WellWorn]: "ItemWearWW",
  [CS2ItemWear.BattleScarred]: "ItemWearBS"
};

type Version = "normal" | "souvenir" | "statTrak";

/** Kept while going from skin to skin. */
const scenery: {
  environment: EnvironmentName;
  mirror: boolean;
  shadows: boolean;
} = { environment: "sky", mirror: true, shadows: true };

/** One skin in 3D, with only the variations that skin really has. */
export function SkinStage({
  item,
  onSelect,
  phases
}: {
  item: CS2EconomyItem;
  onSelect: (item: CS2EconomyItem) => void;
  phases: CS2EconomyItem[];
}) {
  const translate = useTranslate();
  const [wear, setWear] = useState(() =>
    item.hasWear() ? item.getMinimumWear() : 0
  );
  const [seed, setSeed] = useState(CS2_MIN_SEED);
  const [version, setVersion] = useState<Version>("normal");
  const [kills, setKills] = useState(0);
  const [petStyle, setPetStyle] = useState(1);
  const [attributes, setAttributes] = useState<Record<string, number>>({});
  const [petAttributes, setPetAttributes] = useState<PetAttribute[]>([]);
  const [{ environment, mirror, shadows }, setScenery] = useState({
    ...scenery
  });

  const hasWear = item.hasWear();
  const hasSeed = item.isPaintable() && item.hasSeed();
  const styleCount = item.isPet() ? item.getStyleCount() : 0;
  const versions = useMemo(
    () => [
      { label: translate("EditorTypeNormal"), value: "normal" as Version },
      ...(item.hasStatTrak()
        ? [
            {
              label: translate("EditorStatTrak"),
              value: "statTrak" as Version
            }
          ]
        : []),
      ...(item.hasSouvenir()
        ? [
            {
              label: translate("EditorSouvenir"),
              value: "souvenir" as Version
            }
          ]
        : [])
    ],
    [item, translate]
  );
  // Another phase can have other limits.
  const shownWear = hasWear
    ? Math.min(item.getMaximumWear(), Math.max(item.getMinimumWear(), wear))
    : undefined;
  const shown: CS2BaseInventoryItem = {
    id: item.id,
    seed: hasSeed ? seed : undefined,
    statTrak: version === "statTrak" ? kills : undefined,
    style: styleCount > 0 ? petStyle : undefined,
    wear: shownWear
  };
  const viewer = useItemViewer(shown);
  const name = [
    version === "statTrak"
      ? translate("EditorStatTrak")
      : version === "souvenir"
        ? translate("EditorSouvenir")
        : undefined,
    item.name,
    item.alternateName !== undefined ? `(${item.alternateName})` : undefined
  ]
    .filter((part) => part !== undefined)
    .join(" ");

  function updateScenery(values: Partial<typeof scenery>) {
    Object.assign(scenery, values);
    setScenery({ ...scenery });
  }

  return (
    <>
      <div className="relative h-[52dvh] min-w-0 shrink-0 overflow-hidden lg:h-full lg:flex-1 lg:shrink">
        {viewer === "model" ? (
          <ModelViewer
            attributes={attributes}
            className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
            environment={environment}
            item={shown}
            label={name}
            mirror={mirror}
            onShown={(model) => setPetAttributes(model.petAttributes)}
            options={STAGE_OPTIONS}
            shadows={shadows}
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center">
            <ItemImage className="w-lg" item={item} wear={shownWear} />
            <p className="text-neutral-300">{translate("SkinsNo3d")}</p>
          </div>
        )}
      </div>
      <section className="space-y-1.5 overflow-y-auto border-white/10 bg-black/25 p-3 text-sm backdrop-blur-md lg:w-80 lg:border-l">
        <h1
          className="mb-3 border-b-3 pb-2 text-xl/tight font-medium text-balance"
          style={{ borderColor: item.rarityColor }}
        >
          {name}
        </h1>
        {phases.length > 1 && (
          <EditorLabel block label={translate("SkinsPhase")}>
            <div className="mt-1 flex">
              <Segments
                label={translate("SkinsPhase")}
                onChange={(id) => onSelect(CS2Economy.getById(id))}
                options={phases.map(({ alternateName, id }) => ({
                  label: alternateName ?? "",
                  value: id
                }))}
                value={item.id}
                wrap
              />
            </div>
          </EditorLabel>
        )}
        {versions.length > 1 && (
          <EditorLabel block label={translate("EditorType")}>
            <div className="mt-1 flex">
              <Segments
                label={translate("EditorType")}
                onChange={setVersion}
                options={versions}
                value={version}
              />
            </div>
          </EditorLabel>
        )}
        {version === "statTrak" && (
          <EditorLabel block label={translate("SkinsKills")}>
            <input
              aria-label={translate("SkinsKills")}
              className="mt-1 h-7 w-full rounded-sm bg-neutral-950/40 px-2 outline-hidden focus:ring-2 focus:ring-blue-500/50"
              max={MAX_KILLS}
              min={0}
              onChange={({ target }) =>
                setKills(
                  Math.min(
                    MAX_KILLS,
                    Math.max(0, Math.floor(target.valueAsNumber || 0))
                  )
                )
              }
              type="number"
              value={kills}
            />
          </EditorLabel>
        )}
        {shownWear !== undefined && (
          <EditorLabel
            block
            label={`${translate("EditorWear")}: ${translate(
              WEAR_LABELS[CS2Economy.getWearFromValue(shownWear)]
            )}`}
          >
            <div className="mt-1 flex items-center gap-2 px-1.5">
              <EditorStepRangeWithInput
                inputStyles="w-20 min-w-0"
                key={item.id}
                max={item.getMaximumWear()}
                maxLength={wearStringMaxLen}
                min={item.getMinimumWear()}
                onChange={setWear}
                randomizable
                step={CS2_WEAR_FACTOR}
                stepRangeStyles="min-w-0 flex-1"
                transform={wearToString}
                type="float"
                validate={(value) => CS2Economy.safeValidateWear(value, item)}
                value={shownWear}
              />
            </div>
          </EditorLabel>
        )}
        {hasSeed && (
          <EditorLabel block label={translate("EditorPattern")}>
            <div className="mt-1 flex items-center gap-2 px-1.5">
              <EditorStepRangeWithInput
                inputStyles="w-20 min-w-0"
                max={item.getMaximumSeed()}
                maxLength={String(item.getMaximumSeed()).length}
                min={item.getMinimumSeed()}
                onChange={setSeed}
                randomizable
                step={1}
                stepRangeStyles="min-w-0 flex-1"
                type="int"
                validate={(value) => CS2Economy.safeValidateSeed(value, item)}
                value={seed}
              />
            </div>
          </EditorLabel>
        )}
        {styleCount > 1 && (
          <EditorLabel block label={translate("EditorStyle")}>
            <div className="mt-1 flex">
              <Segments
                label={translate("EditorStyle")}
                onChange={setPetStyle}
                options={Array.from({ length: styleCount }, (_, index) => ({
                  label: String(index + 1),
                  value: index + 1
                }))}
                value={petStyle}
                wrap
              />
            </div>
          </EditorLabel>
        )}
        {petAttributes.map(({ name, steps, trait }) => {
          const value = attributes[name] ?? 0.5;
          const label =
            trait !== undefined ? translate(TRAIT_LABELS[trait]) : name;
          return (
            <EditorLabel block key={name} label={label}>
              <div className="px-1.5">
                <EditorRange
                  aria-label={label}
                  format={(value) =>
                    steps !== undefined
                      ? `${value + 1}/${steps}`
                      : `${Math.round(value * 100)}%`
                  }
                  max={steps !== undefined ? steps - 1 : 1}
                  min={0}
                  onChange={(value) =>
                    setAttributes((attributes) => ({
                      ...attributes,
                      // Inside its step, whatever the rounding.
                      [name]:
                        steps !== undefined ? (value + 0.01) / steps : value
                    }))
                  }
                  step={steps !== undefined ? 1 : 0.01}
                  value={
                    steps !== undefined ? Math.floor(value * steps) : value
                  }
                  valueStyles="w-10 tabular-nums"
                />
              </div>
            </EditorLabel>
          );
        })}
        {viewer === "model" && (
          <>
            <EditorLabel block label={translate("SkinsEnvironment")}>
              <div className="mt-1 flex">
                <Segments
                  label={translate("SkinsEnvironment")}
                  onChange={(environment) => updateScenery({ environment })}
                  options={ENVIRONMENTS.map(([value, token]) => ({
                    label: translate(token),
                    value
                  }))}
                  value={environment}
                />
              </div>
            </EditorLabel>
            <EditorLabel label={translate("SkinsReflections")}>
              <EditorToggle
                aria-label={translate("SkinsReflections")}
                checked={mirror}
                onChange={({ target }) =>
                  updateScenery({ mirror: target.checked })
                }
              />
            </EditorLabel>
            <EditorLabel label={translate("SkinsShadows")}>
              <EditorToggle
                aria-label={translate("SkinsShadows")}
                checked={shadows}
                onChange={({ target }) =>
                  updateScenery({ shadows: target.checked })
                }
              />
            </EditorLabel>
          </>
        )}
      </section>
    </>
  );
}
