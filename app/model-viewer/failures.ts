/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * What went wrong with our viewer since the page loaded, so that whatever it
 * couldn't show goes straight to the alternative the next time.
 */
export class ModelFailures {
  private isAvailable = true;
  private readonly items = new Set<number>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.version;

  canShow(id: number) {
    return this.isAvailable && !this.items.has(id);
  }

  /** No WebGL, a lost context, or the viewer itself didn't load. */
  reportUnavailable() {
    this.isAvailable = false;
    this.emit();
  }

  reportItem(id: number) {
    this.items.add(id);
    this.emit();
  }

  private emit() {
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
}

export const modelFailures = new ModelFailures();
