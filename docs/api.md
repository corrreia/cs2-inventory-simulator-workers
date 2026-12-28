# API for Developers

Two endpoints for the game server. `https://<site>` is wherever the site is hosted.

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

## Increment item StatTrak

```http
POST https://<site>/api/increment-item-stattrak
```

### Request

> [!IMPORTANT]  
> When `apiKey` is sent, it must have `api` or `stattrak_increment` scope. When omitted, the request is only accepted if the `apiPublicStatTrakIncrement` rule is enabled for the user, and it is rate-limited per item to approximately 17 requests per minute. Workers Rate Limiting is intentionally permissive and enforced independently at each Cloudflare location.

```typescript
type PostIncrementItemStatTrakRequest = {
  apiKey?: string;
  targetUid: number;
  userId: string;
};
```

### Response

- Returns `401` when using an invalid API key, or when `apiKey` is omitted and the `apiPublicStatTrakIncrement` rule is disabled for the user.
- Returns `429` when `apiKey` is omitted and the rate limit for the item has been exceeded.
- Returns `400` when the user does not exist, target uid is invalid, or the item is not equipped.
- Returns `204` when the increment was successful.
