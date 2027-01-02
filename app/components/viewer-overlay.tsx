/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import clsx from "clsx";
import { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLockScroll } from "./hooks/use-lock-scroll";
import { useOverlayTransition } from "./hooks/use-overlay-transition";

export function ViewerOverlay({
  children,
  footer,
  header,
  overlayClassName,
  viewer
}: {
  children?: ReactNode;
  /** With one, the viewer only takes the room between it and the header. */
  footer?: ReactNode;
  header: ReactNode;
  overlayClassName?: string;
  viewer: ReactNode;
}) {
  const transition = useOverlayTransition();
  useLockScroll();
  return createPortal(
    <div
      className={clsx(
        "fixed top-0 left-0 z-50 size-full overflow-hidden backdrop-blur-xs select-none",
        transition.className,
        overlayClassName
      )}
      {...transition.rootProps}
    >
      {footer === undefined ? (
        <>
          {viewer}
          <div className="pointer-events-none absolute top-0 left-0 w-full pt-8 text-center">
            {header}
          </div>
        </>
      ) : (
        <div className="flex size-full flex-col">
          <div className="pointer-events-none pt-4 text-center lg:pt-8">
            {header}
          </div>
          <div className="min-h-0 flex-1">{viewer}</div>
          <div className="pb-4 lg:pb-8">{footer}</div>
        </div>
      )}
      {children}
    </div>,
    document.body
  );
}
