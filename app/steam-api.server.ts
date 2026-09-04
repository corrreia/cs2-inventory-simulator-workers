/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

const PlayerSummaries = z.object({
  response: z.object({
    players: z.array(
      z.object({
        avatarmedium: z.string(),
        personaname: z.string(),
        steamid: z.string()
      })
    )
  })
});

export async function getSteamUserSummary(userId: string, apiKey: string) {
  const url = new URL(
    "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/"
  );
  url.searchParams.set("key", apiKey);
  url.searchParams.set("steamids", userId);
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`Steam API returned HTTP ${response.status}.`);
  }
  const player = PlayerSummaries.parse(await response.json()).response
    .players[0];
  if (player === undefined) {
    throw new Error("Steam user was not found.");
  }
  return {
    avatar: { medium: player.avatarmedium },
    nickname: player.personaname,
    steamID: player.steamid
  };
}
