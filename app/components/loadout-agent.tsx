/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2BaseInventoryItem, CS2InventoryItem } from "@ianlucas/cs2-lib";
import clsx from "clsx";
import { toInventoryItem } from "~/shared/inventory";
import { useShowsModel } from "./hooks/use-shows-model";
import { ItemImage } from "./item-image";
import { ModelViewer } from "./model-viewer";

const LOADOUT_AGENT_MODEL = {
  interactive: false,
  margin: 0.87,
  small: true,
  tallMargin: 1.04
};

interface LoadoutAgentProps {
  item: CS2InventoryItem | CS2BaseInventoryItem;
}

function LoadoutAgent2d({ item }: LoadoutAgentProps) {
  return (
    <ItemImage
      className="max-h-full w-full object-contain"
      item={toInventoryItem(item)}
    />
  );
}

function LoadoutAgentModel({ item }: LoadoutAgentProps) {
  return (
    <ModelViewer
      className="pointer-events-none size-full"
      item={item}
      label={toInventoryItem(item).name}
      options={LOADOUT_AGENT_MODEL}
    />
  );
}

export function LoadoutAgent({
  className,
  item
}: LoadoutAgentProps & { className?: string }) {
  const showsModel = useShowsModel(item);
  return (
    <div className={clsx("flex items-center justify-center", className)}>
      {showsModel ? (
        <LoadoutAgentModel item={item} />
      ) : (
        <LoadoutAgent2d item={item} />
      )}
    </div>
  );
}
