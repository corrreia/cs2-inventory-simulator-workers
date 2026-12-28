# CS2 loadout for csrs

A site where players choose the skins they use on a [csrs](https://github.com/corrreia/csrs) Counter-Strike 2 server. It works like the game's own loadout screen: an agent on each side, and whatever skin you want in each slot.

## Based on CS2 Inventory Simulator

This project is based on [**CS2 Inventory Simulator**](https://github.com/ianlucas/cs2-inventory-simulator) by [Ian Lucas](https://github.com/ianlucas), under the [MIT License](License.txt). The interface, the item catalog ([cs2-lib](https://github.com/ianlucas/cs2-lib)) and most of the code come from it, and the item images and 3D viewer are still served by the original project. If you want the complete simulator, with case opening and everything else, use [inventory.cstrike.app](https://inventory.cstrike.app/).

What is different here:

- The loadout is the home page, and a skin can be picked straight into a slot.
- Chickens have their own slot in the loadout.
- Cases, keys, tools, storage units, rankings and everything else about unboxing are gone.
- It runs on Cloudflare Workers and D1 instead of Node.js and PostgreSQL.

## What it does

- **Loadout:** weapons, knives, gloves, agents, chickens, music kits, graffiti and medals for each team, with as many saved loadouts as you want.
- **Inventory:** keep skins and crafts for later.
- **Craft and edit:** wear, pattern, StatTrak, name tag, stickers, charms and patches.
- **API:** the game server reads what each player has equipped.

Signing in with Steam is what lets the server know your loadout.

## Running it

It needs Node.js 24.

```sh
npm install
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

## Documentation

- [Hosting it on Cloudflare](docs/self-hosting.md)
- [Rules](docs/rules.md)
- [API](docs/api.md)
