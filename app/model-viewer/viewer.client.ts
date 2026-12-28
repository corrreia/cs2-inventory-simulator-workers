/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// The 3D viewer itself, in a chunk of its own: import it only from an effect.
import { prefersReducedMotion } from "~/reduced-motion";
import type { ViewerItemInput } from "~/viewer";
import { ItemModel } from "./engine/item-model";
import type { PetAttribute } from "./engine/pet";
import { Stage, type EnvironmentName, type StageOptions } from "./engine/stage";
import { getLook, getModelItem } from "./model-item";

export interface ShownModel {
  petAttributes: PetAttribute[];
}

/** One canvas, which shows one item at a time. */
export class ModelView {
  private readonly stage: Stage;
  private readonly observer: IntersectionObserver;
  private model: ItemModel | undefined;
  /** Counts the items asked for, so a slow one doesn't replace a later one. */
  private generation = 0;
  /** What gives the model shown its size. */
  private build = "";
  private isOnScreen = false;
  private isDisposed = false;
  private last = 0;

  /** Throws when the browser has no WebGL. */
  constructor(
    host: HTMLElement,
    private readonly options: StageOptions & {
      /** Smaller textures, for agents shown at the size of a column. */
      small?: boolean;
      onLost: () => void;
    }
  ) {
    this.stage = new Stage(host, options);
    this.stage.renderer.domElement.addEventListener(
      "webglcontextlost",
      this.handleLost
    );
    this.observer = new IntersectionObserver(([entry]) => {
      this.isOnScreen = entry.isIntersecting;
      this.schedule();
    });
    this.observer.observe(host);
  }

  setEnvironment(name: EnvironmentName) {
    this.stage.setEnvironment(name);
  }

  setFloor(shadows: boolean, mirror: boolean) {
    this.stage.setFloor(shadows, mirror);
  }

  /** Resolves once it is drawn, or undefined if something else replaced it. */
  async show(
    input: ViewerItemInput,
    attributes?: Record<string, number>
  ): Promise<ShownModel | undefined> {
    const mine = ++this.generation;
    const item = getModelItem(input);
    const look = getLook(input, attributes);
    if (item === undefined) {
      throw new Error(`Item ${input.id} has no model.`);
    }
    const build = `${look.pattern}/${look.level}`;
    const view = {
      side: [
        "glove",
        "keychain",
        "melee",
        "sticker",
        "tool",
        "weapon"
      ].includes(item.type),
      yaw: item.type === "melee" ? 180 : 0
    };
    if (this.model?.item.id === item.id) {
      await this.model.update(look);
      if (
        mine === this.generation &&
        item.type === "pet" &&
        build !== this.build
      ) {
        this.build = build;
        this.stage.show(this.model.root, view);
      }
    } else {
      const model = await ItemModel.load(
        item,
        this.stage,
        look,
        this.options.small === true && item.type === "agent"
      );
      // Until its shaders are ready the item would be left out of the frame.
      const { camera, renderer, scene } = this.stage;
      await renderer.compileAsync(model.root, camera, scene);
      if (mine !== this.generation) {
        model.dispose();
        return undefined;
      }
      this.stage.clear();
      this.model?.dispose();
      this.model = model;
      this.build = build;
      this.stage.show(model.root, view);
      this.stage.animated =
        model.mixer !== undefined && !prefersReducedMotion();
    }
    return mine === this.generation && !this.isDisposed
      ? { petAttributes: this.model.petAttributes }
      : undefined;
  }

  /** What was drawn while the canvas couldn't be seen may be gone. */
  redraw() {
    this.stage.refresh();
  }

  dispose() {
    this.isDisposed = true;
    this.generation++;
    this.observer.disconnect();
    const { renderer } = this.stage;
    renderer.setAnimationLoop(null);
    renderer.domElement.removeEventListener(
      "webglcontextlost",
      this.handleLost
    );
    this.stage.clear();
    this.model?.dispose();
    this.model = undefined;
    this.stage.dispose();
  }

  private readonly handleLost = () => this.options.onLost();

  /** Browsers already stop animation frames in a hidden tab. */
  private schedule() {
    this.last = 0;
    this.redraw();
    this.stage.renderer.setAnimationLoop(
      this.isOnScreen ? this.handleFrame : null
    );
  }

  private readonly handleFrame = (time: number) => {
    if (this.stage.animated && this.last > 0) {
      this.model?.mixer?.update((time - this.last) / 1000);
    }
    this.last = time;
    this.stage.tick(time);
  };
}
