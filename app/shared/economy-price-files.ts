/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { EconomyListingPrice } from "./economy";

export const ECONOMY_PRICES_PATH = "/economy-prices";

const ITEMS_PER_SHARD = 256;

export type EconomyPriceRow = Required<EconomyListingPrice> & {
  statTrak: boolean;
};

export type EconomyPriceShard = Record<string, EconomyPriceRow[]>;

export function getEconomyPriceShard(itemId: number) {
  return Math.floor(itemId / ITEMS_PER_SHARD);
}
