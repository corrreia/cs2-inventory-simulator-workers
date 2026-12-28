/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2BaseInventoryItem, CS2InventoryItem } from "@ianlucas/cs2-lib";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { toInventoryItem } from "~/shared/inventory";
import { toViewerItem } from "~/viewer";
import { useItemViewer } from "./hooks/use-item-viewer";
import { useViewer } from "./hooks/use-viewer";
import { useViewerStatus } from "./hooks/use-viewer-status";
import { ItemImage } from "./item-image";
import { ModelViewer } from "./model-viewer";
import { Viewer } from "./viewer";

const LOADOUT_AGENT_ZOOM = 0.4;
// The same size on screen in our viewer.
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

function LoadoutAgent3d({ item }: LoadoutAgentProps) {
  const { api, viewerProps } = useViewer({ item });
  const viewerStatus = useViewerStatus(api);
  const [isLoading, setIsLoading] = useState(true);
  const appearance = JSON.stringify(toViewerItem(item));

  useEffect(() => api?.on("loading", ({ busy }) => setIsLoading(busy)), [api]);

  useEffect(() => {
    api?.setItem(item);
  }, [api, appearance]);

  if (viewerStatus.isUnavailable) {
    return <LoadoutAgent2d item={item} />;
  }

  return (
    <Viewer
      {...viewerProps}
      className="pointer-events-none size-full border-0 bg-transparent"
      pauseIcons={isLoading}
      style={{ colorScheme: "normal" }}
      zoom={LOADOUT_AGENT_ZOOM}
    />
  );
}

export function LoadoutAgent({
  className,
  item
}: LoadoutAgentProps & { className?: string }) {
  const viewer = useItemViewer(item);
  return (
    <div className={clsx("flex items-center justify-center", className)}>
      {viewer === "model" ? (
        <LoadoutAgentModel item={item} />
      ) : viewer === "embed" ? (
        <LoadoutAgent3d item={item} />
      ) : (
        <LoadoutAgent2d item={item} />
      )}
    </div>
  );
}
