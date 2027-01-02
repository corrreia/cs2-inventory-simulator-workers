# Extracting the 3D models

The 3D viewer and the item images are files from Counter-Strike 2. They belong to Valve: they are never committed to this repository or put in the build. You extract them from your own installation and keep them in a private R2 bucket, which the site reads through `/models/*`.

## What you need

- A Counter-Strike 2 installation. It is only read.
- Node.js 24 or later and the .NET 10 SDK.
- A checkout of [cs2-lib](https://github.com/ianlucas/cs2-lib). The data here was made with commit `3b6e89d`, unchanged.
- About 60 GB of free disk. The output is about 11 GB and `scripts/workdir/decompiled`, an intermediate folder, about 33 GB.
- About two hours for a full run.

## 1. Extract with cs2-lib

In the cs2-lib checkout:

```sh
npm install
CS2_CSGO_PATH="<CS2>/game/csgo" INPUT_SKIP_UPLOAD=true npm run item-generator
```

`<CS2>` is the folder of the installation, for example `~/.local/share/Steam/steamapps/common/Counter-Strike Global Offensive`. Leave the `STORAGE_*` variables unset so nothing is sent anywhere. The run writes to `scripts/workdir/output` and also updates cs2-lib's own data in `scripts/data` and `src`.

## 2. Extract the painting code, plates and patches

These come from the game too, and are not part of cs2-lib. In this repository:

```sh
export CS2="<CS2>/game/csgo"
dotnet build -c Release prototipo-3d/extrair-shaders
E=prototipo-3d/extrair-shaders/bin/Release/net10.0/extrair-shaders
CS2_LIB_DIR=<cs2-lib> npx tsx prototipo-3d/cobertura.ts --variantes > variants.txt
$E "$CS2/shaders_vulkan_dir.vpk" prototipo-3d/gerado < variants.txt
$E --stattrak "$CS2/pak01_dir.vpk" prototipo-3d/gerado/stattrak
$E --nametag "$CS2/pak01_dir.vpk" prototipo-3d/gerado/nametag
$E --patches "$CS2/pak01_dir.vpk" patches-png
CS2_LIB_DIR=<cs2-lib> npx tsx scripts/build-stattrak-mounts.ts prototipo-3d/gerado/stattrak/mounts.json
rm variants.txt
```

The patch cloths come out as PNG; the site reads them as 512 px WebP in `prototipo-3d/gerado/patches`. With [ImageMagick](https://imagemagick.org):

```sh
mkdir -p prototipo-3d/gerado/patches
magick mogrify -path prototipo-3d/gerado/patches -resize 512x512 -format webp -quality 90 patches-png/*.png
rm -r patches-png
```

`prototipo-3d/gerado` is ignored by git.

## 3. Tell the site which files changed

The published cs2-lib can name models from an older version of the game. This writes the differences (file names only) to `app/model-viewer/model-files.json`, which is committed:

```sh
CS2_LIB_DIR=<cs2-lib> npx tsx scripts/build-model-files.ts
```

## 4. Upload to R2

List what the site needs, check what would be sent, then send it:

```sh
CS2_LIB_DIR=<cs2-lib> npx tsx scripts/list-model-files.ts > files.tsv
export CLOUDFLARE_ACCOUNT_ID=<account> MODELS_BUCKET=cs2-inventory-models
npx tsx scripts/upload-model-files.ts files.tsv --max-gb=10 --dry-run
npx tsx scripts/upload-model-files.ts files.tsv --max-gb=10
```

The list leaves out what the site never asks for. It goes by key:

| Folder | What it holds |
| --- | --- |
| `images/` | The still picture of every item |
| `models/`, `models/512/` | GLB models and their data; smaller agents for phones |
| `materials/`, `textures/` | What each skin is painted with |
| `animations/` | The few poses the viewer plays |
| `shaders/v1/` | The painting code, StatTrak counter, name plate and patch cloths |

The upload only adds. A file already in the bucket is left alone, and one with the same name and different content stops the run before anything is sent. At the end it compares every file with the bucket.

## After a CS2 update

Run all four steps again. cs2-lib names its files with a hash of their content, so changed files get new names and are added next to the old ones.

The files in `shaders/v1` have fixed names and are cached for a year. If one of them changes, publish the set under a new folder, `shaders/v2`, and change `SHADERS_PREFIX` in `scripts/list-model-files.ts` and the address the viewer reads them from.

## Local development

The local bucket starts empty. To read the real one, add `"remote": true` to the `MODELS` binding in `wrangler.jsonc`, and don't commit it.
