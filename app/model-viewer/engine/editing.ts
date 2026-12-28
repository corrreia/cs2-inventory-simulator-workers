// Moving what a weapon wears with the pointer: stickers slide over its paint
// and the charm over the places the game lets it hang from.
import * as THREE from "three";
import type { ItemModel, Picked } from "./item-model";
import type { Stage } from "./stage";

export interface EditEvents {
  onCharmMove?: (position: { x: number; y: number; z: number }) => void;
  /** Undefined when the visitor picks nothing. */
  onSelect?: (picked: "charm" | number | undefined) => void;
  /** From the place the sticker's own schema gives it. */
  onStickerMove?: (index: number, offset: { x: number; y: number }) => void;
  /** In degrees, clockwise. */
  onStickerTurn?: (index: number, degrees: number) => void;
}

/** In pixels: below this, a press is a click. */
const SLACK = 4;
/** In degrees, for each step of the mouse wheel. */
const TURN = 5;

export class Editing {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private held: Picked | undefined;
  private pointerId: number | undefined;
  private start = { x: 0, y: 0 };
  private isMoving = false;

  constructor(
    private readonly stage: Stage,
    private readonly getModel: () => ItemModel | undefined,
    private readonly getEvents: () => EditEvents
  ) {
    const { domElement } = stage.renderer;
    // Before the camera's own controls, which are on the same element.
    domElement.addEventListener("pointerdown", this.handleDown, true);
    domElement.addEventListener("pointermove", this.handleMove);
    domElement.addEventListener("pointerup", this.handleUp);
    domElement.addEventListener("pointercancel", this.handleUp);
    domElement.addEventListener("wheel", this.handleWheel, {
      capture: true,
      passive: false
    });
  }

  dispose() {
    const { domElement } = this.stage.renderer;
    domElement.removeEventListener("pointerdown", this.handleDown, true);
    domElement.removeEventListener("pointermove", this.handleMove);
    domElement.removeEventListener("pointerup", this.handleUp);
    domElement.removeEventListener("pointercancel", this.handleUp);
    domElement.removeEventListener("wheel", this.handleWheel, true);
  }

  private aim({ clientX, clientY }: MouseEvent) {
    const { camera, renderer } = this.stage;
    const box = renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2
    );
    this.raycaster.setFromCamera(this.pointer, camera);
    return this.raycaster;
  }

  private canMove(picked: Picked | undefined) {
    const { onCharmMove, onStickerMove } = this.getEvents();
    return (
      picked !== undefined &&
      (picked.kind === "charm" ? onCharmMove : onStickerMove) !== undefined
    );
  }

  private readonly handleDown = (event: PointerEvent) => {
    // With Shift the camera's controls pan.
    if (event.button !== 0 || event.shiftKey || this.pointerId !== undefined) {
      return;
    }
    const picked = this.getModel()?.pick(this.aim(event));
    this.held = this.canMove(picked) ? picked : undefined;
    this.pointerId = event.pointerId;
    this.start = { x: event.clientX, y: event.clientY };
    this.isMoving = false;
    if (this.held) {
      this.stage.controls.enabled = false;
      this.stage.renderer.domElement.setPointerCapture(event.pointerId);
    }
  };

  private readonly handleMove = (event: PointerEvent) => {
    const { held } = this;
    if (this.pointerId === undefined) {
      const isOver =
        event.pointerType === "mouse" &&
        this.canMove(this.getModel()?.pick(this.aim(event)));
      this.stage.renderer.domElement.style.cursor = isOver ? "move" : "";
      return;
    }
    if (event.pointerId !== this.pointerId) {
      return;
    }
    const { x, y } = this.start;
    this.isMoving ||= Math.hypot(event.clientX - x, event.clientY - y) > SLACK;
    if (!this.isMoving || held === undefined) {
      return;
    }
    const model = this.getModel();
    const { onCharmMove, onStickerMove } = this.getEvents();
    if (held.kind === "charm") {
      const point = model?.dragCharm(this.aim(event));
      if (point) {
        onCharmMove?.({ x: point.x, y: point.y, z: point.z });
      }
    } else {
      const offset = model?.dragSticker(this.aim(event), held);
      if (offset) {
        onStickerMove?.(held.index, { x: offset.x, y: offset.y });
      }
    }
  };

  private readonly handleWheel = (event: WheelEvent) => {
    const { onStickerTurn } = this.getEvents();
    if (onStickerTurn === undefined || event.deltaY === 0 || event.ctrlKey) {
      return;
    }
    const picked = this.getModel()?.pick(this.aim(event));
    if (picked?.kind === "sticker") {
      event.preventDefault();
      event.stopImmediatePropagation();
      onStickerTurn(picked.index, Math.sign(event.deltaY) * TURN);
    }
  };

  private readonly handleUp = (event: PointerEvent) => {
    if (event.pointerId !== this.pointerId) {
      return;
    }
    const { held } = this;
    this.pointerId = undefined;
    this.held = undefined;
    this.stage.controls.enabled = true;
    if (held || !this.isMoving) {
      this.getEvents().onSelect?.(
        held && (held.kind === "charm" ? "charm" : held.index)
      );
    }
  };
}
