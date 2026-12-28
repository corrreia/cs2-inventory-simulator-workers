/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { EconomyListingPrice } from "~/shared/economy";
import {
  ECONOMY_PRICES_PATH,
  EconomyPriceShard,
  getEconomyPriceShard
} from "~/shared/economy-price-files";
import { findStaticAsset } from "~/static-assets.server";

/**
 * The item's prices by exterior. Souvenir prices aren't in the snapshot, and
 * StatTrak ones may be missing, so those fall back to the regular item's.
 */
export async function findEconomyPrices({
  id,
  souvenir,
  statTrak
}: {
  id: number;
  souvenir: boolean;
  statTrak: boolean;
}): Promise<EconomyListingPrice[]> {
  const shard = await findStaticAsset<EconomyPriceShard>(
    `${ECONOMY_PRICES_PATH}/${getEconomyPriceShard(id)}.json`
  );
  const rows = shard?.[id] ?? [];
  const matching = rows.filter((row) => row.statTrak === statTrak);
  const isFallback = statTrak && matching.length === 0;
  return (isFallback && !souvenir ? rows : matching).map(
    ({ approximate, exterior, price }) => ({
      approximate: approximate || souvenir || isFallback,
      exterior,
      price
    })
  );
}
