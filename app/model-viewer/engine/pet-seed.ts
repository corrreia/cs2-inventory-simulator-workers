// What a pet's seed decides, as the game's client works it out: the numbers
// its plumage takes, and how each part of a grown hen's body is proportioned.
import * as THREE from "three";
import type { Raw } from "./recipe";
import { valveRandom } from "./rng";

const ROLLS = 10;
/** By level: an egg or a chick has no proportions of its own. */
const PRESETS: Record<number, string> = { 2: "adolescent", 3: "adult" };

interface Characteristic {
  name: string;
  sequence_max: string;
  sequence_min: string;
}

const metadata = (model: Raw): Raw =>
  model.m_modelInfo?.m_keyValueText?.chicken_metadata ?? {};

/** The attributes of its materials, by name. */
export function seededAttributes(
  model: Raw,
  seed: number | undefined
): Record<string, number> {
  if (seed === undefined) {
    return {};
  }
  const random = valveRandom(seed);
  const rolls = Array.from({ length: ROLLS }, () => random(0, 1));
  const params: { name: string; value: string }[] =
    metadata(model).matparams ?? [];
  return Object.fromEntries(
    params.map(({ name, value }) => [
      name.replace("$", ""),
      rolls[THREE.MathUtils.clamp(Math.trunc(Number(value)), 0, ROLLS - 1)]
    ])
  );
}

/** From 0 to 1, how far each part is from its smallest to its largest. */
export function seededProportions(
  model: Raw,
  seed: number | undefined,
  level: number | undefined
): Record<string, number> {
  const preset: { max: string; min: string; name: string }[] =
    metadata(model).procedural_geometry_poses?.presets?.[
      PRESETS[level ?? -1] ?? ""
    ] ?? [];
  if (seed === undefined) {
    return {};
  }
  const random = valveRandom(seed);
  const proportions: Record<string, number> = {};
  for (const { max, min, name } of preset) {
    const value = random(Number(min), Number(max));
    if (name === "comb") {
      for (const part of ["comb_front", "comb_back"]) {
        proportions[part] = THREE.MathUtils.clamp(
          value * random(0.8, 1.2),
          0,
          1
        );
      }
    } else {
      proportions[name] = value;
    }
  }
  return proportions;
}

/** The poses of each part, to add to whatever the pet is doing. */
export function proportionClips(
  model: Raw,
  root: THREE.Object3D,
  animations: THREE.AnimationClip[]
) {
  const characteristics: Characteristic[] =
    metadata(model).procedural_geometry_poses?.characteristics ?? [];
  const additive = (name: string) => {
    const clip = animations.find((animation) => animation.name === name);
    return clip && difference(clip, root);
  };
  return characteristics.flatMap(({ name, sequence_max, sequence_min }) => {
    const max = additive(sequence_max);
    const min = additive(sequence_min);
    return max && min ? [{ max, min, name }] : [];
  });
}

/** What a pose changes from how the model was built. */
function difference(clip: THREE.AnimationClip, root: THREE.Object3D) {
  const pose = clip.clone();
  pose.tracks = pose.tracks.filter(
    (track) => root.getObjectByName(track.name.split(".")[0]) !== undefined
  );
  const rest = new THREE.AnimationClip(
    "rest",
    0,
    pose.tracks.map((track) => {
      const [name, property] = track.name.split(".");
      const bone = root.getObjectByName(name) as THREE.Object3D;
      const values = bone[
        property as "position" | "quaternion" | "scale"
      ].toArray() as number[];
      const Track = track.constructor as typeof THREE.VectorKeyframeTrack;
      return new Track(track.name, [0], values);
    })
  );
  return THREE.AnimationUtils.makeClipAdditive(pose, 0, rest);
}
