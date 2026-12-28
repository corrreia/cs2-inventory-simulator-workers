/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import clsx from "clsx";
import { getSoundProps } from "~/interface-sounds";
import { FitMarquee } from "./marquee";

/** A row of exclusive choices; it wraps when `wrap` is set. */
export function Segments<T extends string | number>({
  label,
  onChange,
  options,
  value,
  wrap
}: {
  label: string;
  onChange: (value: T) => void;
  options: { label: string; value: T }[];
  value?: T;
  wrap?: boolean;
}) {
  return (
    <div
      aria-label={label}
      className={clsx(
        "flex min-w-0 flex-1 gap-0.5 rounded-sm bg-neutral-950/40 p-0.5",
        wrap && "flex-wrap"
      )}
      role="group"
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <button
            aria-pressed={isSelected}
            className={clsx(
              "flex h-7 cursor-default items-center justify-center px-2 text-sm outline-hidden transition focus-visible:ring-2 focus-visible:ring-blue-500/50",
              wrap ? "min-w-8 grow" : "min-w-0 flex-1",
              isSelected
                ? "bg-blue-500/50 text-white"
                : "text-neutral-400 hover:bg-black/30 hover:text-neutral-200"
            )}
            key={option.value}
            onClick={() => {
              if (!isSelected) {
                onChange(option.value);
              }
            }}
            type="button"
            {...getSoundProps({
              press: isSelected ? "none" : "checkbox_toggle"
            })}
          >
            {wrap ? (
              option.label
            ) : (
              <FitMarquee className="min-w-0">{option.label}</FitMarquee>
            )}
          </button>
        );
      })}
    </div>
  );
}
