/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, expect, test, vi } from "vitest";
import type { EconomyPriceRow } from "~/shared/economy-price-files";
import { findEconomyPrices } from "./economy-price.server";

const { findStaticAsset } = vi.hoisted(() => ({ findStaticAsset: vi.fn() }));

vi.mock("~/static-assets.server", () => ({ findStaticAsset }));

function row(
  exterior: EconomyPriceRow["exterior"],
  price: number,
  { approximate = false, statTrak = false } = {}
): EconomyPriceRow {
  return { approximate, exterior, price, statTrak };
}

function mockRows(id: number, rows: EconomyPriceRow[]) {
  findStaticAsset.mockResolvedValue({ [id]: rows });
}

beforeEach(() => {
  findStaticAsset.mockReset();
});

test("findEconomyPrices reads the file that has the item", async () => {
  await findEconomyPrices({ id: 244, souvenir: false, statTrak: true });
  expect(findStaticAsset).toHaveBeenCalledWith("/economy-prices/0.json");
  await findEconomyPrices({ id: 256, souvenir: false, statTrak: true });
  expect(findStaticAsset).toHaveBeenLastCalledWith("/economy-prices/1.json");
});

test("findEconomyPrices returns nothing for an item without a file", async () => {
  findStaticAsset.mockResolvedValue(undefined);
  expect(
    await findEconomyPrices({ id: 244, souvenir: false, statTrak: false })
  ).toEqual([]);
});

test("findEconomyPrices returns each exterior's price as a number", async () => {
  mockRows(244, [row("FN", 12.345678), row("FT", 3)]);
  expect(
    await findEconomyPrices({ id: 244, souvenir: false, statTrak: false })
  ).toEqual([
    { approximate: false, exterior: "FN", price: 12.345678 },
    { approximate: false, exterior: "FT", price: 3 }
  ]);
});

test("findEconomyPrices keeps whether the snapshot approximated a price", async () => {
  mockRows(1345, [row("FN", 1052.64, { approximate: true })]);
  expect(
    await findEconomyPrices({ id: 1345, souvenir: false, statTrak: false })
  ).toEqual([{ approximate: true, exterior: "FN", price: 1052.64 }]);
});

test("findEconomyPrices returns an item without wear's listing without exterior", async () => {
  mockRows(11422, [row(null, 0.5)]);
  expect(
    await findEconomyPrices({ id: 11422, souvenir: false, statTrak: false })
  ).toEqual([{ approximate: false, exterior: null, price: 0.5 }]);
});

test("findEconomyPrices keeps only listings matching StatTrak", async () => {
  const rows = [row("FN", 10), row("MW", 30, { statTrak: true })];
  mockRows(244, rows);
  expect(
    await findEconomyPrices({ id: 244, souvenir: false, statTrak: false })
  ).toEqual([{ approximate: false, exterior: "FN", price: 10 }]);
  mockRows(244, rows);
  expect(
    await findEconomyPrices({ id: 244, souvenir: false, statTrak: true })
  ).toEqual([{ approximate: false, exterior: "MW", price: 30 }]);
});

test("findEconomyPrices approximates a StatTrak item without StatTrak listings by its regular listings", async () => {
  mockRows(244, [row("FN", 10), row("FT", 3)]);
  expect(
    await findEconomyPrices({ id: 244, souvenir: false, statTrak: true })
  ).toEqual([
    { approximate: true, exterior: "FN", price: 10 },
    { approximate: true, exterior: "FT", price: 3 }
  ]);
});

test("findEconomyPrices approximates a souvenir by its regular listings", async () => {
  mockRows(244, [row("FN", 10), row("MW", 30, { statTrak: true })]);
  expect(
    await findEconomyPrices({ id: 244, souvenir: true, statTrak: false })
  ).toEqual([{ approximate: true, exterior: "FN", price: 10 }]);
});
