/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";

export function useInspectItem() {
  const [inspectItem, setInspectItem] = useState<{ uid: number }>();

  return {
    closeInspectItem: () => setInspectItem(undefined),
    handleInspectItem: (uid: number) => setInspectItem({ uid }),
    inspectItem
  };
}
