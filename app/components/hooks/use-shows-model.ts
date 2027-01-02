/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSyncExternalStore } from "react";
import { modelFailures } from "~/model-viewer/failures";
import { type ViewerItemInput, getViewerItemKind } from "~/viewer";

/**
 * Whether an item is shown in 3D or, without a model or WebGL, as an image.
 * Follows the failures, so a parent swaps to the image when the viewer gives up.
 */
export function useShowsModel(item: ViewerItemInput): boolean {
  useSyncExternalStore(
    modelFailures.subscribe,
    modelFailures.getSnapshot,
    modelFailures.getSnapshot
  );
  return (
    getViewerItemKind(item) !== undefined && modelFailures.canShow(item.id)
  );
}
