/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import clsx from "clsx";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { modelFailures } from "~/model-viewer/failures";
import type {
  EnvironmentName,
  StageOptions
} from "~/model-viewer/engine/stage";
import type { ModelView, ShownModel } from "~/model-viewer/viewer.client";
import { type ViewerItemInput, toViewerItem } from "~/viewer";
import { viewerClientAvailability } from "~/viewer-client-availability";
import { useViewerIconPausedWhile } from "./hooks/use-viewer-icon";

/**
 * An item in our own 3D viewer. It reports what it can't show to
 * `modelFailures`; the parent, through `useItemViewer`, then shows something
 * else. The options are read once, when it mounts.
 */
export function ModelViewer({
  attributes,
  className,
  environment = "sky",
  item,
  label,
  mirror = false,
  onShown,
  options,
  shadows = true,
  style
}: {
  /** A chicken's plumage, by the game's name for each attribute. */
  attributes?: Record<string, number>;
  className?: string;
  environment?: EnvironmentName;
  item: ViewerItemInput;
  label: string;
  mirror?: boolean;
  onShown?: (model: ShownModel) => void;
  options?: Pick<
    StageOptions,
    "background" | "interactive" | "margin" | "tallMargin"
  > & { small?: boolean };
  shadows?: boolean;
  style?: CSSProperties;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ModelView>();
  const [isShown, setIsShown] = useState(false);
  const optionsRef = useRef(options);
  const onShownRef = useRef(onShown);
  const appearance = JSON.stringify([toViewerItem(item), attributes]);

  useEffect(() => {
    onShownRef.current = onShown;
  }, [onShown]);

  useViewerIconPausedWhile(!isShown);

  useEffect(() => {
    const host = hostRef.current;
    let created: ModelView | undefined;
    let isMounted = true;
    import("~/model-viewer/viewer.client")
      .then(({ ModelView }) => {
        if (!isMounted || host === null) {
          return;
        }
        try {
          created = new ModelView(host, {
            ...optionsRef.current,
            onLost: () => modelFailures.reportUnavailable()
          });
          setView(created);
        } catch (error) {
          console.warn("[ModelViewer]", error);
          // The original viewer needs WebGL as well: only the image is left.
          viewerClientAvailability.reportUnsupported(undefined, "webgl");
          modelFailures.reportUnavailable();
        }
      })
      .catch((error) => {
        console.warn("[ModelViewer]", error);
        if (isMounted) {
          modelFailures.reportUnavailable();
        }
      });
    return () => {
      isMounted = false;
      created?.dispose();
    };
  }, []);

  useEffect(() => view?.setEnvironment(environment), [view, environment]);
  useEffect(() => view?.setFloor(shadows, mirror), [view, shadows, mirror]);

  useEffect(() => {
    let isCurrent = true;
    view
      ?.show(item, attributes)
      .then((model) => {
        if (isCurrent && model !== undefined) {
          setIsShown(true);
          onShownRef.current?.(model);
        }
      })
      .catch((error) => {
        if (isCurrent) {
          console.warn("[ModelViewer]", error);
          modelFailures.reportItem(item.id);
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [view, appearance]);

  useEffect(() => {
    if (isShown) {
      view?.redraw();
    }
  }, [view, isShown]);

  return (
    <div
      aria-label={label}
      className={clsx(
        "transition-opacity duration-300 [&>canvas]:block",
        !isShown && "opacity-0",
        className
      )}
      onTransitionEnd={() => view?.redraw()}
      ref={hostRef}
      role="img"
      style={style}
    />
  );
}
