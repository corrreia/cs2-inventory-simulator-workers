/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSyncExternalStore } from "react";
import { useRules } from "~/components/app-context";
import { type ItemViewer, chooseViewer } from "~/model-viewer/choice";
import { modelFailures } from "~/model-viewer/failures";
import { VIEWER_INSPECT_KINDS, type ViewerItemInput } from "~/viewer";
import { useViewerAvailability } from "./use-viewer-availability";

/** Follows the failures, so a parent swaps viewers when ours gives up. */
export function useItemViewer(item: ViewerItemInput): ItemViewer {
  const { viewer, viewerAttachmentsOnly } = useRules();
  const { canUse3d } = useViewerAvailability(item, {
    kinds: VIEWER_INSPECT_KINDS
  });
  useSyncExternalStore(
    modelFailures.subscribe,
    modelFailures.getSnapshot,
    modelFailures.getSnapshot
  );
  // Ours doesn't depend on the original viewer being up, only on the rules.
  const is3dAllowed =
    viewerAttachmentsOnly !== true &&
    (viewer.available || viewer.reason !== "disabled");
  return chooseViewer(item, {
    canUseEmbed: canUse3d,
    canUseModel: is3dAllowed && modelFailures.canShow(item.id)
  });
}
