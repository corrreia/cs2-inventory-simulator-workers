# CS2 loadout for csrs

A site where players choose the skins they use on a [csrs](https://github.com/corrreia/csrs) Counter-Strike 2 server. It works like the game's own loadout screen: an agent on each side, and whatever skin you want in each slot.

## Based on CS2 Inventory Simulator

This project is based on [**CS2 Inventory Simulator**](https://github.com/ianlucas/cs2-inventory-simulator) by [Ian Lucas](https://github.com/ianlucas), under the [MIT License](License.txt). The interface, the item catalog ([cs2-lib](https://github.com/ianlucas/cs2-lib)) and most of the code come from it. If you want the complete simulator, with case opening and everything else, use [inventory.cstrike.app](https://inventory.cstrike.app/).

What is different here:

- The loadout is the home page, and a skin can be picked straight into a slot.
- Chickens have their own slot in the loadout.
- Agents, chickens and skins are shown by our own 3D viewer, with a page to browse every skin in the game.
- Cases, keys, tools, storage units, rankings and everything else about unboxing are gone.
- It runs on Cloudflare Workers and D1 instead of Node.js and PostgreSQL.

## What it does

- **Loadout:** weapons, knives, gloves, agents, chickens, music kits, graffiti and medals for each team, with as many saved loadouts as you want.
- **Inventory:** keep skins and crafts for later.
- **Craft and edit:** wear, pattern, StatTrak, name tag, stickers, charms and patches.
- **Skins 3D:** every weapon, knife, glove, agent and chicken, with each one's wear, pattern, phase, StatTrak and colors.
- **API:** the game server reads what each player has equipped.

Signing in with Steam is what lets the server know your loadout.

## The 3D viewer

- **Models and textures** belong to Valve. They were extracted from Counter-Strike 2 and are kept in a private bucket that the site reads from; none are in this repository.
- **Painting formulas** follow the game's own shaders, with the help of [ChainSkins/cs2-3d-viewer](https://github.com/ChainSkins/cs2-3d-viewer) ([MIT](app/model-viewer/engine/LICENSE-cs2-3d-viewer.txt)). [What came from where](app/model-viewer/engine/ORIGEM-DAS-FORMULAS.md) (in Portuguese).
- **Without WebGL** the items show as still pictures.
- **Fonts:** [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) and [Exo 2](https://fonts.google.com/specimen/Exo+2), under the SIL Open Font License, served by the site itself.
- **Approximations:** the lighting is ours and not a map's, and agents stand still.

## Running it

It needs Node.js 24.

```sh
npm install
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

The local bucket starts empty, so item pictures and 3D models are missing until you [extract and upload them](docs/extracting-models.md), or point the local site at your bucket.

## Documentation

- [Hosting it on Cloudflare](docs/self-hosting.md)
- [Extracting the 3D models](docs/extracting-models.md)
- [Rules](docs/rules.md)
- [API](docs/api.md)
