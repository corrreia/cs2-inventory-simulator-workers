// Runs a paint kit's .vcompmat: the recipe the game follows to know which
// parameters and textures go into the colour and roughness/metalness passes.
import { valveRandom } from "./rng";

export type Value = number | string | number[];
export type Params = Record<string, Value>;
/* eslint-disable @typescript-eslint/no-explicit-any -- raw Valve KV3 as JSON */
export type Raw = Record<string, any>;

export interface Recipe {
  color: Params;
  metalness: Params;
  /** Every texture the recipe generates, by the parameter it fills. */
  textures: Record<string, Params>;
  /** What the recipe sets on the final material (g_tNormal, pearlescence...). */
  material: Params;
}

export type LoadJson = (path: string) => Promise<Raw>;

interface Container {
  params: Params;
  bounds: Record<string, [number, number][]>;
}

export function readMaterial(raw: Raw): Params {
  const params: Params = {};
  const read = (list: string, key: string, map: (value: any) => Value) => {
    for (const entry of raw[list] ?? []) {
      params[entry.m_name] = map(entry[key]);
    }
  };
  const numbers = (value: string[]) => value.map(Number);
  read("m_intParams", "m_nValue", Number);
  read("m_floatParams", "m_flValue", Number);
  read("m_vectorParams", "m_value", numbers);
  read("m_textureParams", "m_pValue", String);
  read("m_intAttributes", "m_nValue", Number);
  read("m_stringAttributes", "m_value", String);
  return params;
}

function readVariable(raw: Raw): { value: Value; bounds?: [number, number][] } {
  const type = String(raw.m_nVariableType).replace("LOOSE_VARIABLE_TYPE_", "");
  if (raw.m_strTextureRuntimeResourcePath !== undefined) {
    return { value: raw.m_strTextureRuntimeResourcePath };
  }
  if (type === "BOOLEAN") {
    return { value: /^(1|true)$/i.test(String(raw.m_bValueBoolean)) ? 1 : 0 };
  }
  if (type.startsWith("INTEGER")) {
    return { value: Number(raw.m_nValueIntX ?? 0) };
  }
  if (type === "COLOR4") {
    return { value: raw.m_cValueColor4.map((v: string) => Number(v) / 255) };
  }
  if (type.startsWith("FLOAT")) {
    const axes = ["X", "Y", "Z", "W"].slice(0, Number(type.slice(5)));
    const values = axes.map((a) => Number(raw[`m_flValueFloat${a}`] ?? 0));
    const bounds = axes.map((a): [number, number] => [
      Number(raw[`m_flValueFloat${a}_Min`] ?? 0),
      Number(raw[`m_flValueFloat${a}_Max`] ?? 1)
    ]);
    const hasBounds = /^(1|true)$/i.test(String(raw.m_bHasFloatBounds));
    return {
      value: values.length === 1 ? values[0] : values,
      bounds: hasBounds ? bounds : undefined
    };
  }
  return { value: String(raw.m_strValue ?? "") };
}

export async function runRecipe(
  path: string,
  target: Params,
  options: { wear: number; seed: number },
  loadJson: LoadJson
): Promise<Recipe> {
  const containers = new Map<string, Container>();
  const mutators: Raw[] = [];
  const get = (alias: string) => {
    const container = containers.get(alias) ?? { bounds: {}, params: {} };
    containers.set(alias, container);
    return container;
  };

  const collect = async (file: string) => {
    const raw = await loadJson(file);
    for (const point of raw.m_Points ?? []) {
      for (const step of point.m_vecCompositeMaterialAssemblyProcedures ?? []) {
        for (const include of step.m_vecCompMatIncludes ?? []) {
          await collect(include);
        }
        for (const input of step.m_vecCompositeInputContainers ?? []) {
          const alias: string = input.m_strAlias ?? "";
          const kind = String(
            input.m_nCompositeMaterialInputContainerSourceType
          ).replace("CONTAINER_SOURCE_TYPE_", "");
          if (kind === "SPECIFIC_MATERIAL") {
            containers.set(alias, {
              bounds: {},
              params: readMaterial(
                await loadJson(input.m_strSpecificContainerMaterial)
              )
            });
          } else if (kind === "MATERIAL_FROM_TARGET_ATTR") {
            const attribute = target[input.m_strAttrName];
            containers.set(alias, {
              bounds: {},
              params:
                typeof attribute === "string"
                  ? readMaterial(await loadJson(attribute))
                  : {}
            });
          } else if (kind === "VARIABLE_FROM_TARGET_ATTR") {
            const attribute: string = input.m_strAttrNameForVar;
            containers.set(alias, {
              bounds: {},
              params:
                target[attribute] === undefined
                  ? {}
                  : { [attribute]: target[attribute] }
            });
          } else if (kind.startsWith("TARGET")) {
            containers.set(alias, { bounds: {}, params: { ...target } });
          } else {
            const container = get(alias);
            for (const variable of input.m_vecLooseVariables ?? []) {
              if (variable.m_strResourceMaterial) {
                // The newer gloves keep their paint in a whole material.
                Object.assign(
                  container.params,
                  readMaterial(await loadJson(variable.m_strResourceMaterial))
                );
                continue;
              }
              const { value, bounds } = readVariable(variable);
              container.params[variable.m_strName] = value;
              if (bounds) {
                container.bounds[variable.m_strName] = bounds;
              }
            }
          }
        }
        mutators.push(...(step.m_vecPropertyMutators ?? []));
      }
    }
  };
  await collect(path);
  get("econ_instance").params.g_flWearAmount = options.wear;
  get("econ_instance").params.g_nRandomSeed = options.seed;
  // The second glove rolls from the next seed.
  get("econ_instance").params.g_nRandomSeedAlt = options.seed + 1;

  const passes = (mutator: Raw) =>
    (mutator.m_vecConditions ?? []).every((condition: Raw) => {
      const value = containers.get(condition.m_strMutatorConditionContainerName)
        ?.params[condition.m_strMutatorConditionContainerVarName];
      const kind = String(condition.m_nMutatorCondition);
      const text = String(
        condition.m_strMutatorConditionContainerVarValue ?? ""
      )
        .replace(/^true$/i, "1")
        .replace(/^false$/i, "0");
      const result = kind.endsWith("EQUALS")
        ? value !== undefined && String(value) === text
        : value !== undefined && value !== "";
      return /^(0|false)$/i.test(String(condition.m_bPassWhenTrue ?? "1"))
        ? !result
        : result;
    });

  const roll = (mutator: Raw) => {
    const [seedAlias, seedName] = String(
      mutator.m_strRandomRollInputVars_SeedInputVar
    ).split(".");
    const random = valveRandom(
      Number(containers.get(seedAlias)?.params[seedName] ?? options.seed)
    );
    for (const name of mutator.m_vecRandomRollInputVars_InputVarsToRoll ?? []) {
      const [alias, variable, components = "x"] = String(name).split(".");
      const container = get(alias);
      const bounds = container.bounds[variable];
      // A variable without bounds still uses up its rolls.
      const rolled = [...components].map((_, i) =>
        random(...(bounds?.[i] ?? ([0, 1] as [number, number])))
      );
      if (bounds) {
        container.params[variable] = rolled.length === 1 ? rolled[0] : rolled;
      }
    }
  };

  const recipe: Recipe = {
    color: {},
    material: {},
    metalness: {},
    textures: {}
  };
  const run = (list: Raw[], output: Params) => {
    for (const mutator of list) {
      if (!passes(mutator)) {
        continue;
      }
      const command = String(mutator.m_nMutatorCommandType).replace(
        "COMP_MAT_PROPERTY_MUTATOR_",
        ""
      );
      if (command === "CONDITIONAL_MUTATORS") {
        run(mutator.m_vecConditionalMutators ?? [], output);
      } else if (command === "RANDOM_ROLL_INPUT_VARIABLES") {
        roll(mutator);
      } else if (command === "COPY_MATCHING_KEYS") {
        const source = containers.get(
          mutator.m_strCopyMatchingKeys_InputContainerSrc
        );
        Object.assign(output, source?.params);
      } else if (command === "COPY_PROPERTY") {
        const value = containers.get(
          mutator.m_strCopyProperty_InputContainerSrc
        )?.params[mutator.m_strCopyProperty_InputContainerProperty];
        if (value !== undefined) {
          output[mutator.m_strCopyProperty_TargetProperty] = value;
        }
      } else if (command === "SET_VALUE") {
        const { value } = readVariable(mutator.m_nSetValue_Value);
        output[mutator.m_nSetValue_Value.m_strName] = value;
      } else if (command === "GENERATE_TEXTURE") {
        const pass = {
          ...containers.get(mutator.m_strGenerateTexture_InitialContainer)
            ?.params
        };
        run(mutator.m_vecTexGenInstructions ?? [], pass);
        recipe.textures[mutator.m_strGenerateTexture_TargetParam] = pass;
        if (mutator.m_strGenerateTexture_TargetParam === "g_tColor") {
          recipe.color = pass;
        } else {
          recipe.metalness = pass;
        }
      }
    }
  };
  run(mutators, recipe.material);
  return recipe;
}
