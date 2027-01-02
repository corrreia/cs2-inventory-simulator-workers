/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { faGripVertical, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  CS2_INVENTORY_RULES,
  CS2_STICKER_OFFSET_FACTOR,
  CS2BaseInventoryItem,
  CS2Economy,
  CS2EconomyItem,
  CS2InventoryItem,
  getNextStickerSchema
} from "@ianlucas/cs2-lib";
import clsx from "clsx";
import {
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { range } from "~/shared/number";
import { useRules, useTranslate } from "./app-context";
import {
  AppliedStickerEditor,
  type AppliedStickerData
} from "./applied-sticker-editor";
import {
  AttachmentEditorDrawer,
  AttachmentSlotsDrawer,
  attachmentName
} from "./attachment-3d-drawer";
import { ButtonWithTooltip } from "./button-with-tooltip";
import { useNameItemString } from "./hooks/use-name-item";
import { useShowsModel } from "./hooks/use-shows-model";
import { ItemImage } from "./item-image";
import { ModelViewer } from "./model-viewer";
import { ModalButton } from "./modal-button";
import { Presence } from "./presence";
import { SelectStickerModal } from "./select-sticker-modal";
import { StickerSlotGrid } from "./sticker-slot-grid";
import { UseItemFooter } from "./use-item-footer";
import { UseItemHeader } from "./use-item-header";
import { ViewerOverlay } from "./viewer-overlay";

type Stickers = NonNullable<CS2BaseInventoryItem["stickers"]>;
type Sticker = Stickers[string];

function toArray(stickers: Stickers, maxSchema: number): Sticker[] {
  return CS2InventoryItem.stickersToArray(stickers, maxSchema);
}

function toRecord(stickers: Sticker[]): Stickers {
  return CS2InventoryItem.stickersFromArray(stickers) ?? {};
}

// Room for the header and the drawers.
const VIEWER_OPTIONS = { margin: 1.15, tallMargin: 1.75 };

const round = (value: number) => {
  const steps = Math.round(value / CS2_STICKER_OFFSET_FACTOR);
  return Number((steps * CS2_STICKER_OFFSET_FACTOR).toFixed(4)) || undefined;
};

function Sticker3dEditorOverlay({
  forItem,
  keychains,
  nameTag,
  onChange,
  onClose,
  seed,
  statTrak,
  stickerFilter,
  value,
  wear
}: {
  forItem: CS2EconomyItem | CS2InventoryItem;
  keychains?: CS2BaseInventoryItem["keychains"];
  nameTag?: string;
  onChange: (value: Stickers) => void;
  onClose: () => void;
  seed?: number;
  statTrak?: number;
  stickerFilter?: (item: CS2EconomyItem) => boolean;
  value: Stickers;
  wear?: number;
}) {
  const translate = useTranslate();
  const nameItemString = useNameItemString();
  const { inventoryItemMaxStickers } = useRules();

  const maxSchema = forItem.getStickerSchemaCount();

  const [stickers, setStickers] = useState<Sticker[]>(() =>
    toArray(value, maxSchema)
  );
  const [selected, setSelected] = useState<number>();
  const [selecting, setSelecting] = useState<
    { mode: "add" } | { mode: "replace"; index: number }
  >();
  const [hovered, setHovered] = useState<number>();
  const [formVersion, setFormVersion] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragDelta, setDragDelta] = useState(0);
  const [dragTarget, setDragTarget] = useState(0);
  const [noTransition, setNoTransition] = useState(false);
  const isDragging = dragIndex !== null;

  const stickersRef = useRef(stickers);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dragIndexRef = useRef<number | null>(null);
  const dragStartYRef = useRef(0);
  const dragStartPosRef = useRef(0);
  const dragTargetRef = useRef(0);
  const rowStepRef = useRef(0);
  const onCloseRef = useRef(onClose);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onCloseRef.current = onClose;
    onChangeRef.current = onChange;
  }, [onChange, onClose]);

  const shown: CS2BaseInventoryItem = {
    id: forItem.id,
    keychains,
    nameTag,
    seed,
    statTrak,
    stickers: toRecord(stickers),
    wear
  };
  const showsModel = useShowsModel(shown);

  useEffect(() => {
    if (!showsModel) {
      onChangeRef.current(toRecord(stickersRef.current));
      onCloseRef.current();
    }
  }, [showsModel]);

  function handleTurn(index: number, degrees: number) {
    const turned = (stickersRef.current[index]?.rotation ?? 0) + degrees;
    // cs2-lib only takes rotations between -180 and 180.
    const rotation = ((((turned + 180) % 360) + 360) % 360) - 180;
    stageStickers(
      stickersRef.current.map((sticker, i) =>
        i === index ? { ...sticker, rotation: rotation || undefined } : sticker
      )
    );
    setFormVersion((version) => version + 1);
  }

  function handleMove(index: number, offset: { x: number; y: number }) {
    const x = round(offset.x);
    const y = round(offset.y);
    if (
      !CS2_INVENTORY_RULES.stickerX.check(x ?? 0, forItem) ||
      !CS2_INVENTORY_RULES.stickerY.check(y ?? 0, forItem)
    ) {
      return;
    }
    stageStickers(
      stickersRef.current.map((sticker, i) =>
        i === index ? { ...sticker, x, y } : sticker
      )
    );
    setFormVersion((version) => version + 1);
  }

  const count = stickers.length;
  const dragFrom = dragIndex ?? -1;
  const selectedSticker =
    selected !== undefined ? stickers[selected] : undefined;

  useLayoutEffect(() => {
    if (dragIndex === null) {
      return;
    }
    const first = rowRefs.current[0]?.getBoundingClientRect().top;
    const second = rowRefs.current[1]?.getBoundingClientRect().top;
    if (first !== undefined && second !== undefined) {
      rowStepRef.current = second - first;
    }
  }, [dragIndex]);

  useEffect(() => {
    if (!noTransition) {
      return;
    }
    const raf = requestAnimationFrame(() => setNoTransition(false));
    return () => cancelAnimationFrame(raf);
  }, [noTransition]);

  function stageStickers(next: Sticker[]) {
    stickersRef.current = next;
    setStickers(next);
  }

  function handleApply() {
    onChangeRef.current(toRecord(stickersRef.current));
    onCloseRef.current();
  }

  function handleSelect(item: CS2EconomyItem) {
    const target = selecting;
    setSelecting(undefined);
    if (target === undefined) {
      return;
    }
    if (target.mode === "add") {
      if (count >= inventoryItemMaxStickers) {
        return;
      }
      const index = count;
      const schema = getNextStickerSchema(stickers, maxSchema);
      const next = [...stickers, { id: item.id, schema }];
      stageStickers(next);
      setSelected(index);
    } else {
      const { index } = target;
      const next = stickers.map((sticker, i) =>
        i === index ? { ...sticker, id: item.id } : sticker
      );
      stageStickers(next);
    }
  }

  const handleSelectRef = useRef(handleSelect);
  useEffect(() => {
    handleSelectRef.current = handleSelect;
  });
  const handleSelectSticker = useCallback(
    (item: CS2EconomyItem) => handleSelectRef.current(item),
    []
  );
  const handleSelectClose = useCallback(() => setSelecting(undefined), []);

  function handleRemove(index: number) {
    const next = stickers.filter((_, i) => i !== index);
    stageStickers(next);
    if (selected === index) {
      setSelected(undefined);
    } else if (selected !== undefined && selected > index) {
      setSelected(selected - 1);
    }
  }

  function handleToggleSelect(index: number) {
    if (selected === index) {
      setSelected(undefined);
    } else {
      setSelected(index);
    }
  }

  function handleEdit(index: number) {
    return function handleEdit(data: AppliedStickerData) {
      const current = stickers[index];
      if (current === undefined) {
        return;
      }
      // -1 is the form's "auto": the first anchor not used by the other stickers.
      const schema =
        data.schema === -1
          ? getNextStickerSchema(
              stickers.filter((_, i) => i !== index),
              maxSchema
            )
          : data.schema;
      if (
        (current.rotation ?? 0) === (data.rotation || 0) &&
        (current.wear ?? 0) === (data.wear || 0) &&
        (current.x ?? 0) === (data.x || 0) &&
        (current.y ?? 0) === (data.y || 0) &&
        (current.schema ?? index) === schema
      ) {
        return;
      }
      const updated: Sticker = {
        id: current.id,
        rotation: data.rotation || undefined,
        schema,
        wear: data.wear || undefined,
        x: data.x || undefined,
        y: data.y || undefined
      };
      const next = stickers.map((sticker, i) =>
        i === index ? updated : sticker
      );
      stageStickers(next);
    };
  }

  function handleDragStart(index: number) {
    return function handleDragStart(event: PointerEvent<HTMLButtonElement>) {
      if (count < 2) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      setSelected(undefined);
      dragIndexRef.current = index;
      dragStartYRef.current = event.clientY;
      dragStartPosRef.current = index;
      dragTargetRef.current = index;
      setDragIndex(index);
      setDragDelta(0);
      setDragTarget(index);
    };
  }

  function handleDragMove(event: PointerEvent<HTMLButtonElement>) {
    if (dragIndexRef.current === null) {
      return;
    }
    const delta = event.clientY - dragStartYRef.current;
    setDragDelta(delta);
    const step = rowStepRef.current;
    if (step > 0) {
      const position = Math.max(
        0,
        Math.min(count - 1, dragStartPosRef.current + Math.round(delta / step))
      );
      dragTargetRef.current = position;
      setDragTarget(position);
    }
  }

  function handleDragEnd(event: PointerEvent<HTMLButtonElement>) {
    if (dragIndexRef.current === null) {
      return;
    }
    const from = dragStartPosRef.current;
    const to = dragTargetRef.current;
    dragIndexRef.current = null;
    setNoTransition(true);
    setDragIndex(null);
    setDragDelta(0);
    if (to !== from) {
      const next = stickers.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      stageStickers(next);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function rowTransform(position: number): string {
    if (dragIndex === null) {
      return "none";
    }
    if (position === dragIndex) {
      return `translateY(${dragDelta}px)`;
    }
    const step = rowStepRef.current;
    if (
      dragFrom < dragTarget &&
      position > dragFrom &&
      position <= dragTarget
    ) {
      return `translateY(${-step}px)`;
    }
    if (
      dragFrom > dragTarget &&
      position >= dragTarget &&
      position < dragFrom
    ) {
      return `translateY(${step}px)`;
    }
    return "none";
  }

  return (
    <ViewerOverlay
      header={
        <UseItemHeader
          actionDesc={translate("ApplyStickerUseOn")}
          actionItem={nameItemString(forItem)}
          title={translate("ApplyStickerUse")}
          warning={translate("ApplyStickerWarn")}
          stickerHint
        />
      }
      viewer={
        <ModelViewer
          className={clsx(
            "size-full cursor-grab touch-none active:cursor-grabbing",
            isDragging && "pointer-events-none"
          )}
          editing={{
            onSelect: (picked) =>
              setSelected(typeof picked === "number" ? picked : undefined),
            onStickerMove: handleMove,
            onStickerTurn: handleTurn
          }}
          highlightedSticker={isDragging ? undefined : (hovered ?? selected)}
          item={shown}
          label={nameItemString(forItem)}
          options={VIEWER_OPTIONS}
        />
      }
    >
      <AttachmentSlotsDrawer
        label={translate("EditorStickers")}
        listClassName={isDragging ? "overflow-visible" : "overflow-y-auto"}
      >
        {stickers.map((sticker, position) => {
          const item = CS2Economy.getById(sticker.id);
          const isDragged = dragIndex === position;
          const isSelected = selected === position;
          return (
            <div
              key={position}
              ref={(element) => {
                rowRefs.current[position] = element;
              }}
              className={clsx(
                "group pointer-events-auto overflow-hidden rounded-l",
                isDragged
                  ? "z-10 bg-neutral-800 shadow-lg"
                  : clsx(
                      !noTransition && "transition duration-150",
                      isSelected ? "bg-blue-600/40" : "hover:bg-neutral-700/80"
                    )
              )}
              style={{ transform: rowTransform(position) }}
              onMouseEnter={() => setHovered(position)}
              onMouseLeave={() => setHovered(undefined)}
            >
              <div
                className="flex items-center gap-1 p-1 pr-2"
                onClick={() => handleToggleSelect(position)}
              >
                <button
                  className="flex h-12 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-neutral-400 transition hover:text-neutral-200 active:cursor-grabbing"
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={handleDragStart(position)}
                  onPointerMove={handleDragMove}
                  onPointerUp={handleDragEnd}
                  title={translate("StickerPickerReorder")}
                >
                  <FontAwesomeIcon icon={faGripVertical} className="h-4" />
                </button>
                <button
                  className="relative aspect-256/192 h-12 shrink-0 overflow-hidden bg-neutral-950/40"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelecting({ mode: "replace", index: position });
                  }}
                  title={translate("EditorStickerEdit")}
                >
                  <ItemImage item={item} />
                  <div className="absolute top-0 left-0 size-full border-2 border-transparent group-hover:border-blue-500/50" />
                </button>
                <span className="flex-1 truncate px-1 text-sm text-neutral-200">
                  {attachmentName(item.name)}
                </span>
                <ButtonWithTooltip
                  className="shrink-0 rounded-sm p-2 text-neutral-300 transition hover:bg-red-500/40"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleRemove(position);
                  }}
                  tooltip={translate("StickerPickerRemove")}
                >
                  <FontAwesomeIcon icon={faTrashCan} className="h-3.5" />
                </ButtonWithTooltip>
              </div>
            </div>
          );
        })}
        {range(inventoryItemMaxStickers - count).map((index) => (
          <button
            key={`empty-${index}`}
            className="group pointer-events-auto flex items-center gap-1 rounded-l p-1 transition hover:bg-neutral-700/80"
            onClick={() => setSelecting({ mode: "add" })}
          >
            <span className="w-5 shrink-0" />
            <span className="flex aspect-256/192 h-12 shrink-0 items-center justify-center border-2 border-transparent bg-neutral-900 text-xs text-neutral-600 group-hover:border-blue-500/50">
              {translate("StickerPickerNA")}
            </span>
          </button>
        ))}
      </AttachmentSlotsDrawer>
      {selected !== undefined && selectedSticker !== undefined && (
        <AttachmentEditorDrawer
          label={attachmentName(CS2Economy.getById(selectedSticker.id).name)}
        >
          <div className="overflow-y-auto p-2">
            <AppliedStickerEditor
              forItem={forItem}
              isHideItemDisplay
              isHidePreview
              isResetPlacementOnSchema
              item={CS2Economy.getById(selectedSticker.id)}
              key={selected}
              onChange={handleEdit(selected)}
              slot={selected}
              stickers={toRecord(stickers)}
              value={{
                rotation: selectedSticker.rotation ?? 0,
                schema: selectedSticker.schema ?? -1,
                wear: selectedSticker.wear ?? 0,
                x: selectedSticker.x ?? 0,
                y: selectedSticker.y ?? 0
              }}
              valueRevision={formVersion}
            />
          </div>
        </AttachmentEditorDrawer>
      )}
      <div className="pointer-events-none absolute bottom-8 left-0 w-full">
        <UseItemFooter
          className="w-[calc(100%-2rem)] max-w-200"
          right={
            <>
              <ModalButton
                variant="primary"
                onClick={handleApply}
                children={translate("ApplyStickerUse")}
              />
              <ModalButton
                variant="secondary"
                onClick={() => onCloseRef.current()}
                children={translate("InspectClose")}
              />
            </>
          }
        />
      </div>
      <SelectStickerModal
        hidden={selecting === undefined}
        onClose={handleSelectClose}
        onSelect={handleSelectSticker}
        stickerFilter={stickerFilter}
      />
    </ViewerOverlay>
  );
}

export function Sticker3dPicker({
  disabled,
  forItem,
  keychains,
  nameTag,
  onChange,
  seed,
  statTrak,
  stickerFilter,
  value,
  wear
}: {
  disabled?: boolean;
  forItem: CS2EconomyItem | CS2InventoryItem;
  keychains?: CS2BaseInventoryItem["keychains"];
  nameTag?: string;
  onChange: (value: Stickers) => void;
  seed?: number;
  statTrak?: number;
  stickerFilter?: (item: CS2EconomyItem) => boolean;
  value: Stickers;
  wear?: number;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <StickerSlotGrid
        disabled={disabled}
        onSlotClick={() => setIsOpen(true)}
        value={value}
      />
      <Presence present={isOpen}>
        {isOpen ? (
          <Sticker3dEditorOverlay
            forItem={forItem}
            keychains={keychains}
            nameTag={nameTag}
            onChange={onChange}
            onClose={() => setIsOpen(false)}
            seed={seed}
            statTrak={statTrak}
            stickerFilter={stickerFilter}
            value={value}
            wear={wear}
          />
        ) : null}
      </Presence>
    </>
  );
}
