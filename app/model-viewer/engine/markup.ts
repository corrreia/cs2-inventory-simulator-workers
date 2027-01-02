// What a model says about the things that go on it: where its stickers start,
// and the surfaces a charm may hang from. In the game's axes and inches: mounts
// from their bone, everything else from the model itself.
import * as THREE from "three";
import type { Raw } from "./recipe";
import type { Placement } from "./sticker";

export interface Mount {
  bone: string;
  offset: [number, number, number];
  rotation: [number, number, number, number];
}

export interface Markup {
  stickers: Placement[];
  /** Quads: each one's triangles are 0-1-2 and 1-3-2. */
  charmSurfaces: THREE.Vector3[][];
  /** Where a charm hangs when nothing says otherwise. */
  charmHome?: THREE.Vector3;
  nameTag?: Mount;
}

const isLegacy = (entry: Raw) => Number(entry.LegacyModel ?? 0) !== 0;

const corners = ({ Corners }: Raw) =>
  [0, 3, 6, 9].map((i) =>
    new THREE.Vector3().fromArray((Corners as string[]).map(Number), i)
  );
const middle = (points: THREE.Vector3[]) =>
  points
    .reduce((sum, point) => sum.add(point), new THREE.Vector3())
    .divideScalar(points.length);

export function readMarkup(model: Raw, legacy: boolean): Markup {
  const values: Raw = model.m_modelInfo?.m_keyValueText ?? {};
  const mounts: Record<string, Mount> = model.attachments ?? {};
  /** The older model's own, or everything when there is only one model. */
  const own = (entries: Raw[] | undefined) => {
    const all = Object.values(entries ?? []);
    const mine = all.filter((entry) => isLegacy(entry) === legacy);
    return mine.length > 0 ? mine : all;
  };
  const mount = (name: string) =>
    (legacy ? mounts[`${name}_legacy`] : undefined) ?? mounts[name];
  const surfaces = own(values.KeychainMarkup);
  const home =
    surfaces.find((entry) => entry.DefaultLocation !== undefined) ??
    surfaces[0];
  return {
    charmHome: home === undefined ? undefined : middle(corners(home)),
    charmSurfaces: surfaces.map(corners),
    nameTag: mount("nametag"),
    stickers: own(values.StickerMarkup)
      .sort((a, b) => Number(a.Index) - Number(b.Index))
      .map(({ Offset, Rotation, Scale }) => ({
        offset: [Number(Offset[0]), Number(Offset[1])],
        rotation: Number(Rotation),
        scale: Number(Scale)
      }))
  };
}
