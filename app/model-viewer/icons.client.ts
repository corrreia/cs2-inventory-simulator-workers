/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Pictures of the visitor's own items, drawn one at a time by a viewer of their
// own, only for those on screen, and kept by the browser.
import type { ViewerItemInput } from "~/viewer";
import { modelFailures } from "./failures";
import type { ModelView } from "./viewer.client";

export const ICON_SIZE = { height: 384, width: 512 };
/** Change it when the viewer draws differently. */
const CACHE = "item-icons-v1";
const CACHE_PREFIX = "item-icons-";
const MAX_CACHED = 400;
/** In milliseconds. Browsers only allow a few WebGL contexts at once. */
const IDLE_TIME = 10_000;
const DWELL_TIME = 300;

const getRequest = (key: string) => `/item-icons/${encodeURIComponent(key)}`;

interface Wanted {
  item: ViewerItemInput;
  listeners: Set<() => void>;
}

class ItemIcons {
  private readonly urls = new Map<string, string>();
  private readonly failed = new Set<string>();
  private readonly wanted = new Map<string, Wanted>();
  private readonly keys = new Map<Element, string>();
  private readonly visible = new Map<Element, number>();
  private observer: IntersectionObserver | undefined;
  private pauses = 0;
  private isRunning = false;
  private view: { host: HTMLElement; view: ModelView } | undefined;
  private idle: ReturnType<typeof setTimeout> | undefined;

  getUrl(key: string) {
    return this.urls.get(key);
  }

  watch(
    key: string,
    item: ViewerItemInput,
    element: Element,
    listener: () => void
  ) {
    const wanted = this.wanted.get(key) ?? { item, listeners: new Set() };
    wanted.listeners.add(listener);
    this.wanted.set(key, wanted);
    this.keys.set(element, key);
    this.observer ??= new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting) {
          this.visible.set(target, performance.now());
        } else {
          this.visible.delete(target);
        }
      }
      setTimeout(() => void this.run(), DWELL_TIME);
    });
    this.observer.observe(element);
    return () => {
      this.observer?.unobserve(element);
      this.visible.delete(element);
      this.keys.delete(element);
      wanted.listeners.delete(listener);
      if (wanted.listeners.size === 0 && this.wanted.get(key) === wanted) {
        this.wanted.delete(key);
      }
    };
  }

  /** While something bigger loads. */
  pause() {
    this.pauses++;
    return () => {
      this.pauses--;
      void this.run();
    };
  }

  private next() {
    const now = performance.now();
    for (const [element, since] of this.visible) {
      const key = this.keys.get(element);
      if (
        key !== undefined &&
        now - since >= DWELL_TIME * 0.9 &&
        !this.urls.has(key) &&
        !this.failed.has(key)
      ) {
        return key;
      }
    }
    return undefined;
  }

  private async run() {
    if (this.isRunning) {
      return;
    }
    this.isRunning = true;
    clearTimeout(this.idle);
    try {
      let key: string | undefined;
      while (
        this.pauses === 0 &&
        !document.hidden &&
        (key = this.next()) !== undefined
      ) {
        await this.make(key);
      }
    } finally {
      this.isRunning = false;
      this.idle = setTimeout(() => this.close(), IDLE_TIME);
    }
  }

  private async make(key: string) {
    const wanted = this.wanted.get(key);
    if (wanted === undefined) {
      return;
    }
    try {
      const cache = await this.open();
      const cached = await cache?.match(getRequest(key));
      let image = await cached?.blob();
      if (image === undefined) {
        const { view } = await this.start();
        if ((await view.show(wanted.item)) === undefined) {
          return;
        }
        image = await view.capture();
        await cache
          ?.put(getRequest(key), new Response(image))
          .catch(() => undefined);
      }
      this.urls.set(key, URL.createObjectURL(image));
      wanted.listeners.forEach((listener) => listener());
    } catch (error) {
      console.warn("[ItemIcons]", error);
      this.failed.add(key);
    }
  }

  /** Undefined where the browser keeps nothing, as without HTTPS. */
  private async open() {
    if (typeof caches === "undefined") {
      return undefined;
    }
    const cache = await caches.open(CACHE).catch(() => undefined);
    const stored = (await cache?.keys()) ?? [];
    await Promise.all([
      ...stored
        .slice(0, Math.max(0, stored.length - MAX_CACHED))
        .map((request) => cache?.delete(request)),
      ...(await caches.keys())
        .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE)
        .map((name) => caches.delete(name))
    ]);
    return cache;
  }

  private async start() {
    if (this.view === undefined) {
      if (!modelFailures.isAvailable) {
        throw new Error("No WebGL.");
      }
      const { ModelView } = await import("./viewer.client");
      const host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText = `position:fixed;left:-9999px;top:0;width:${ICON_SIZE.width}px;height:${ICON_SIZE.height}px;pointer-events:none`;
      document.body.appendChild(host);
      try {
        const view = new ModelView(host, {
          interactive: false,
          margin: 1.04,
          onLost: () => this.close(),
          pixelRatio: 1,
          shadows: false
        });
        this.view = { host, view };
      } catch (error) {
        host.remove();
        modelFailures.reportUnavailable();
        throw error;
      }
    }
    return this.view;
  }

  private close() {
    this.view?.view.dispose();
    this.view?.host.remove();
    this.view = undefined;
  }
}

export const itemIcons = new ItemIcons();
