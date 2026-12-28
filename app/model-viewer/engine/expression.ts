// Evaluates the small expressions that derive a shader's constants from its
// material's parameters (as ValveResourceFormat prints them).
export type Operand = number | number[];

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  ceil: Math.ceil,
  clamp: (x, low, high) => Math.min(high, Math.max(low, x)),
  cos: Math.cos,
  exp: Math.exp,
  floor: Math.floor,
  frac: (x) => x - Math.floor(x),
  lerp: (a, b, t) => a + (b - a) * t,
  log: Math.log,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
  saturate: (x) => Math.min(1, Math.max(0, x)),
  sin: Math.sin,
  smoothstep: (low, high, x) => {
    const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
    return t * t * (3 - 2 * t);
  },
  sqrt: Math.sqrt,
  SrgbGammaToLinear: (x) =>
    x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
  SrgbLinearToGamma: (x) =>
    x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055,
  tan: Math.tan
};
const BINARY: Record<string, [number, (a: number, b: number) => number]> = {
  "!=": [3, (a, b) => Number(a !== b)],
  "%": [6, (a, b) => a % b],
  "&&": [2, (a, b) => (a ? b : a)],
  "*": [6, (a, b) => a * b],
  "+": [5, (a, b) => a + b],
  "-": [5, (a, b) => a - b],
  "/": [6, (a, b) => a / b],
  "<": [4, (a, b) => Number(a < b)],
  "<=": [4, (a, b) => Number(a <= b)],
  "==": [3, (a, b) => Number(a === b)],
  ">": [4, (a, b) => Number(a > b)],
  ">=": [4, (a, b) => Number(a >= b)],
  "||": [1, (a, b) => a || b]
};
const TOKEN =
  /\s*(\d*\.?\d+(?:[eE][+-]?\d+)?|\.[xyzwrgba]{1,4}\b|[A-Za-z_]\w*|\|\||&&|[!=<>]=|[-+*/%<>()[\],;?:=!.])/y;

const LUMA = [0.2125, 0.7154, 0.0721];
/** 4x4 matrices by rows, as the shaders multiply them: v * M. */
const rows = (cell: (row: number, column: number) => number) =>
  Array.from({ length: 16 }, (_, i) =>
    i >= 12 ? Number(i === 15) : cell(i >> 2, i & 3)
  );
// ValveResourceFormat only gives these names: what they compute is inferred
// from their arguments and checked against the published site.
const MATRICES: Record<string, (...args: Operand[]) => Operand> = {
  // Contrast around the texture's average, then saturation and brightness.
  MatrixColorCorrect2: (settings, average) => {
    const [contrast, saturation, brightness] = settings as number[];
    const pivot = average as number[];
    const mix = (row: number, column: number) =>
      LUMA[column] * (1 - saturation) + (row === column ? saturation : 0);
    return rows((row, column) =>
      column < 3
        ? brightness * contrast * mix(row, column)
        : brightness *
          (1 - contrast) *
          pivot.reduce((sum, x, i) => sum + x * mix(row, i), 0)
    );
  },
  // Recolours: the more saturated the tint, the less is left of the original
  // hue. The tint's own luminance is divided out.
  MatrixColorTint2: (color, strength) => {
    const tint = (color as number[]).slice(0, 3);
    const luminance = LUMA.reduce((sum, x, i) => sum + x * tint[i], 0) || 1;
    const most = Math.max(...tint) || 1;
    const amount = (1 - Math.min(...tint) / most) * (strength as number);
    return rows((row, column) =>
      column === 3
        ? 0
        : (tint[row] / luminance) * LUMA[column] * amount +
          (row === column ? 1 - amount : 0)
    );
  },
  MatrixMultiply: (a, b) =>
    Array.from({ length: 16 }, (_, i) =>
      [0, 1, 2, 3].reduce(
        (sum, k) =>
          sum +
          (a as number[])[(i & 12) + k] * (b as number[])[k * 4 + (i & 3)],
        0
      )
    )
};

/** Applies a function per component; scalars stretch to the longest vector. */
function broadcast(
  apply: (...args: number[]) => number,
  args: Operand[]
): Operand {
  const length = Math.max(
    ...args.map((a) => (Array.isArray(a) ? a.length : 0))
  );
  if (length === 0) {
    return apply(...(args as number[]));
  }
  return Array.from({ length }, (_, i) =>
    apply(...args.map((a) => (Array.isArray(a) ? (a[i] ?? 0) : a)))
  );
}

export function evaluate(
  source: string,
  parameter: (name: string) => Operand,
  feature: (index: number) => number
): Operand {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      throw new Error(`Expressão desconhecida: ${source.slice(at, at + 40)}`);
    }
    tokens.push(match[1]);
  }
  const variables = new Map<string, Operand>();
  let next = 0;
  const expect = (token: string) => {
    if (tokens[next++] !== token) {
      throw new Error(`Falta ${token} em ${source}`);
    }
  };
  const first = (value: Operand) => (Array.isArray(value) ? value[0] : value);

  const list = (close: string) => {
    const values: Operand[] = [];
    while (tokens[next] !== close) {
      values.push(ternary());
      if (tokens[next] === ",") {
        next++;
      }
    }
    next++;
    return values;
  };
  const primary = (): Operand => {
    const token = tokens[next++];
    if (token === "-" || token === "!") {
      return broadcast((x) => (token === "-" ? -x : Number(!x)), [unary()]);
    }
    if (token === "(") {
      const value = ternary();
      expect(")");
      return value;
    }
    if (/^[\d.]/.test(token)) {
      return Number(token);
    }
    if (token === "FEAT") {
      expect("[");
      const index = first(ternary());
      expect("]");
      return feature(index);
    }
    if (token === "TextureAverageColor") {
      expect("(");
      const name = tokens[next++];
      expect(")");
      return parameter(`average ${name}`);
    }
    if (tokens[next] === "(") {
      next++;
      const args = list(")");
      if (/^(float|int|bool)\d?$/.test(token)) {
        return args.length === 1 ? args[0] : args.flat();
      }
      if (token === "exists") {
        return Number(args[0] !== undefined);
      }
      if (token === "dot") {
        const [a, b] = args as number[][];
        return a.reduce((sum, x, i) => sum + x * b[i], 0);
      }
      if (token in MATRICES) {
        return MATRICES[token](...args);
      }
      if (!(token in FUNCTIONS)) {
        throw new Error(`Função desconhecida: ${token}`);
      }
      return broadcast(FUNCTIONS[token], args);
    }
    return variables.get(token) ?? parameter(token);
  };
  const unary = (): Operand => {
    let value = primary();
    while (/^\.[xyzwrgba]+$/.test(tokens[next] ?? "")) {
      const source = [value].flat();
      const picked = [...tokens[next++].slice(1)].map(
        (c) =>
          source["xyzw".includes(c) ? "xyzw".indexOf(c) : "rgba".indexOf(c)]
      );
      value = picked.length === 1 ? picked[0] : picked;
    }
    return value;
  };
  const binary = (level: number): Operand => {
    let left = unary();
    for (;;) {
      const operator = BINARY[tokens[next]];
      if (!operator || operator[0] < level) {
        return left;
      }
      next++;
      left = broadcast(operator[1], [left, binary(operator[0] + 1)]);
    }
  };
  function ternary(): Operand {
    const condition = binary(1);
    if (tokens[next] !== "?") {
      return condition;
    }
    next++;
    const yes = ternary();
    expect(":");
    const no = ternary();
    return first(condition) ? yes : no;
  }

  let result: Operand = 0;
  while (next < tokens.length) {
    if (tokens[next + 1] === "=") {
      const name = tokens[next];
      next += 2;
      variables.set(name, ternary());
    } else {
      result = ternary();
    }
    if (tokens[next] === ";") {
      next++;
    }
  }
  return result;
}
