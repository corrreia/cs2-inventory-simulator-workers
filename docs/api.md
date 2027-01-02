# API for Developers

Three endpoints for the game server. `https://<site>` is wherever the site is hosted.

## Get user equipped items

```http
GET https://<site>/api/equipped/v5/{steamID64}.json
```

### Response

- Returns `200` (`application/json`).

```typescript
interface MeleeEconItem {
  def: number;
  hash: string;
  nametag: string;
  paint: number;
  seed: number;
  stattrak: number;
  stickers: [];
  uid: number;
  wear: number;
}
interface GlovesEconItem {
  def: number;
  hash: string;
  paint: number;
  seed: number;
  wear: number;
}
interface WeaponEconItem {
  def: number;
  hash: string;
  nametag: string;
  paint: number;
  seed: number;
  // Present only on souvenirs, which have item quality 12 in game.
  souvenir?: true;
  stattrak: number;
  stickers: {
    def: number;
    rotation?: number;
    schema?: number;
    slot: number;
    wear: number;
    x?: number;
    y?: number;
  }[];
  keychains: {
    def: number;
    // The highlight reel, for charms with highlights.
    highlight?: number;
    seed: number;
    slot: number;
    sticker?: number;
    x?: number;
    y?: number;
    z?: number;
  }[];
  uid: number;
  wear: number;
}
interface AgentEconItem {
  def: number;
  hash: string;
  stickers: {
    def: number;
    slot: number;
  }[];
}
interface MusicKitEconItem {
  musicId: number;
  stattrak: number;
  uid: number;
}
interface CollectibleEconItem {
  def: number;
}
interface GraffitiEconItem {
  charges: number;
  def: number;
  tint: number;
  uid: number;
}
interface PetEconItem {
  def: number;
  hash: string;
  model: string;
  nametag: string;
  petId: number;
  seed: number;
  style?: number;
  uid: number;
  upgradeLevel: number;
}
type GetUserEquippedItemsResponse = {
  agents?: Record<number, AgentEconItem>;
  collectible?: CollectibleEconItem;
  ctWeapons?: Record<number, WeaponEconItem>;
  gloves?: Record<number, GlovesEconItem>;
  graffiti?: GraffitiEconItem;
  knives?: Record<number, MeleeEconItem>;
  loadout?: Record<number, Record<number, number>>;
  musicKit?: MusicKitEconItem;
  pet?: PetEconItem;
  tWeapons?: Record<number, WeaponEconItem>;
};
```

- `pet` is the chicken the player has equipped, at the stage given by `upgradeLevel`.
- `loadout` is only present while the user has a loadout equipped, and maps each team to the weapon definition index of every `loadout_slot_t` in its weapon grid. The other fields already include the loadout's items.

## Game server key

The endpoints that write take a key: `Authorization: Bearer <key>`. A key with the `game_server` scope can write the skins of any player, so it stays between the game server and the site. The site only stores its SHA-256, so keys saved as plain text by an earlier version stop working: make new ones.

```sh
npx tsx scripts/create-api-key.ts game-server.key game-server.sql "my server"
npx wrangler d1 execute cs2-inventory-simulator --remote --file game-server.sql
```

`game-server.key` holds the key for the game server. To take a key back, delete its row from `ApiCredential`.

## Save skins picked in the game

```http
POST https://<site>/api/game-skins
Authorization: Bearer <key>
```

### Request

> [!IMPORTANT]  
> The key must have `api` or `game_server` scope.

```typescript
type PostGameSkinsRequest = {
  // 1 to 100, applied in order.
  changes: {
    // The weapon's definition index.
    def: number;
    place: "gloves" | "knife" | "weapon";
    // null: back to the default look.
    skin: {
      paint: number;
      seed?: number;
      // Kills so far. Absent when the item is not StatTrak.
      stattrak?: number;
      wear?: number;
    } | null;
    // 2: T, 3: CT.
    team: 2 | 3;
  }[];
  // The player's name, for someone who never signed in on the site.
  name: string;
  // SteamID64.
  userId: string;
};
```

- Each skin goes to the loadout in use, and to the inventory if an equal item is not there yet. A player with no loadouts gets one.
- An item made by an earlier pick is removed once nothing uses it, unless the player gave it a name, stickers or a charm, or it has StatTrak kills.

### Response

- Returns `401` without a valid key.
- Returns `400` when a skin does not exist or is not for that side, or when the inventory is full.
- Returns `409` when the player kept changing things on the site at the same moment. Try again.
- Returns `200` with the same body as [Get user equipped items](#get-user-equipped-items).

## Increment item StatTrak

```http
POST https://<site>/api/increment-item-stattrak
```

### Request

> [!IMPORTANT]  
> The key goes in `Authorization: Bearer <key>` or in `apiKey`, and must have `api`, `game_server` or `stattrak_increment` scope. When omitted, the request is only accepted if the `apiPublicStatTrakIncrement` rule is enabled for the user, and it is rate-limited per item to approximately 17 requests per minute. Workers Rate Limiting is intentionally permissive and enforced independently at each Cloudflare location.

```typescript
type PostIncrementItemStatTrakRequest = {
  // Kills to add, 1 to 1000 (default 1). More than 1 needs a key.
  amount?: number;
  apiKey?: string;
  targetUid: number;
  userId: string;
};
```

### Response

- Returns `401` when using an invalid API key, or when `apiKey` is omitted and the `apiPublicStatTrakIncrement` rule is disabled for the user.
- Returns `429` when `apiKey` is omitted and the rate limit for the item has been exceeded.
- Returns `409` when the inventory changed at the same moment. Try again.
- Returns `400` when the user does not exist, target uid is invalid, or the item is not equipped.
- Returns `204` when the increment was successful.
