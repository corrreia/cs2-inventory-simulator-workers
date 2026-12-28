// Turns the variants of the game's texture-compositing shaders that the skins
// use into WebGL 2 fragment shaders. Only reads the CS2 installation.
//
//   dotnet run --project extrair-shaders -- <shaders_vulkan_dir.vpk> <output dir> < variants.txt
//
// With --stattrak it exports the StatTrak counter models instead:
//
//   dotnet run --project extrair-shaders -- --stattrak <pak01_dir.vpk> <output dir>
//
// Each input line is "<shader> COMBO=VALUE COMBO=VALUE...". The output is Valve's
// code in another form: it stays out of git, like the models and textures.
using System.Text.Json;
using System.Text.RegularExpressions;
using SteamDatabase.ValvePak;
using ValveResourceFormat.CompiledShader;
using ValveResourceFormat.IO;
using Vortice.SpirvCross;

if (args[0] == "--stattrak")
{
    ExportCounters(args[1], args[2]);
    return;
}
using var package = new Package();
package.Read(args[0]);
var output = args[1];
Directory.CreateDirectory(output);
var programs = new Dictionary<string, VfxProgramData>();

while (Console.ReadLine() is { } line)
{
    var words = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
    if (words.Length == 0)
    {
        continue;
    }
    var wanted = words.Skip(1).Select(word => word.Split('=')).ToDictionary(p => p[0], p => int.Parse(p[1]));
    var pixel = Open(words[0], "ps");
    var id = ComboId(pixel, wanted);
    if (!pixel.StaticComboEntries.TryGetValue(id, out var entry))
    {
        Console.Error.WriteLine($"no such variant: {line}");
        continue;
    }
    var data = entry.Unserialize();
    ShaderSpirvReflection.ReflectSpirv((VfxShaderFileVulkan)data.ShaderFiles[0], Backend.GLSL, out var source);
    var vertex = Open(words[0], "vs");
    var vertexData = vertex.StaticComboEntries[ComboId(vertex, wanted)].Unserialize();
    var name = $"{words[0]}_{id}";
    File.WriteAllText(Path.Combine(output, $"{name}.json"), JsonSerializer.Serialize(new
    {
        fragment = ToWebGl(source),
        parameters = Parameters(pixel, data),
        vertexParameters = Parameters(vertex, vertexData),
    }));
}

foreach (var (name, program) in programs.Where(p => p.Key.EndsWith("_ps")).ToList())
{
    File.WriteAllText(Path.Combine(output, $"{name[..^3]}.json"), JsonSerializer.Serialize(new
    {
        // FEAT[n] in an expression is the nth of these.
        features = Open(name[..^3], "features").StaticComboArray.Select(feature => feature.Name),
        combos = program.StaticComboArray.Select(combo => new { name = combo.Name, min = combo.RangeMin, stride = combo.CalculatedComboId }),
    }));
}

VfxProgramData Open(string shader, string stage)
{
    var key = $"{shader}_{stage}";
    if (!programs.TryGetValue(key, out var program))
    {
        var path = $"shaders/vfx/{shader}_vulkan_50_{stage}.vcs";
        package.ReadEntry(package.FindEntry(path) ?? throw new FileNotFoundException(path), out var bytes);
        program = new VfxProgramData();
        program.Read(Path.GetFileName(path), new MemoryStream(bytes));
        programs[key] = program;
    }
    return program;
}

static long ComboId(VfxProgramData program, Dictionary<string, int> wanted) =>
    program.StaticComboArray.Sum(combo =>
        (wanted.GetValueOrDefault(combo.Name, combo.RangeMin) - combo.RangeMin) * combo.CalculatedComboId);

/** The same name can have several definitions; this keeps the one the variant uses. */
static Dictionary<string, object> Parameters(VfxProgramData program, VfxStaticComboData data)
{
    var result = new Dictionary<string, object>();
    foreach (var field in data.VariablesFromStaticCombo.Fields.Concat(data.DynamicComboVariables.SelectMany(v => v.Fields)))
    {
        var variable = program.VariableDescriptions[field.VariableIndex];
        result[variable.Name] = new
        {
            type = variable.VfxType.ToString(),
            floats = variable.FloatDefs,
            ints = variable.IntDefs,
            srgb = variable.SrgbRead,
            expression = variable.DynExp?.Length > 0 ? ShaderUtilHelpers.ParseDynamicExpression(variable.DynExp) : null,
        };
    }
    return result;
}

static string ToWebGl(string source)
{
    source = Regex.Replace(source, @"^(//.*|#.*|SPIRV_CROSS_\w+|\s*SPIRV_CROSS_\w+)$", "", RegexOptions.Multiline);
    source = Regex.Replace(source, @"SPIRV_CROSS_\w+", "");
    source = Regex.Replace(source, @"layout\([^)]*\) uniform sampler \w+;", "");
    source = Regex.Replace(source, @"layout\([^)]*\) uniform texture2D (\w+);", "uniform highp sampler2D $1;");
    source = Regex.Replace(source, @"sampler2D\((\w+), \w+\)", "$1");
    // WebGL has no use for the constant buffer: one uniform per member.
    source = Regex.Replace(source, @"struct \w+\s*\{([^}]*)\};\s*layout\([^)]*\) uniform \w+ _Globals_;",
        match => Regex.Replace(match.Groups[1].Value, @"^\s*(\w+ \w+(\[\d+\])?;)", "uniform $1", RegexOptions.Multiline));
    source = source.Replace("_Globals_.", "");
    source = Regex.Replace(source, @"layout\(location = \d+\) in ", "in ");
    // WebGL has no arrays of arrays: one long array instead.
    foreach (Match nested in Regex.Matches(source, @"\w+ (\w+)\[(\d+)\]\[(\d+)\];"))
    {
        var (name, outer, inner) = (nested.Groups[1].Value, int.Parse(nested.Groups[2].Value), int.Parse(nested.Groups[3].Value));
        source = source.Replace($"{name}[{outer}][{inner}];", $"{name}[{outer * inner}];");
        source = Regex.Replace(source, $@"\b{name}\[([^\[\]]+)\]\[([^\[\]]+)\]", $"{name}[($1) * {inner} + ($2)]");
    }
    source = Regex.Replace(source, @"(\n\s*){2,}", "\n");
    return source.Trim();
}

static void ExportCounters(string archive, string output)
{
    Directory.CreateDirectory(output);
    using var game = new Package();
    game.Read(archive);
    using var loader = new GameFileLoader(game, archive);
    foreach (var name in new[] { "stattrak_module", "stattrak_module_knife" })
    {
        using var model = loader.LoadFileCompiled($"weapons/models/shared/stattrak/{name}.vmdl")
            ?? throw new FileNotFoundException(name);
        var exporter = new GltfModelExporter(loader)
        {
            ExportMaterials = true,
            ProgressReporter = new Progress<string>(_ => { })
        };
        exporter.Export(model, Path.Combine(output, $"{name}.glb"), CancellationToken.None);
    }
}
