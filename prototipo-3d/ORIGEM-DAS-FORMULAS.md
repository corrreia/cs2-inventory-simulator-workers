# Origem das fórmulas

| O quê | Onde | De onde vem |
| --- | --- | --- |
| Pintura das armas, facas e luvas (cor, rugosidade, metal, normais, desgaste) | `gerado/` (fora do git) | Shaders `csgo_customweapon` e `csgo_customglove` do CS2 instalado, convertidos para WebGL por `extrair-shaders/`. São da Valve: ficam só na máquina de quem os extrai. |
| Ordem dos passos, parâmetros e sorteios do seed | `src/recipe.ts` | Lidos dos `.vcompmat` do jogo em cada skin; o código que os executa é nosso. |
| Gerador de números do seed | `src/rng.ts` | Adaptado de [ChainSkins/cs2-3d-viewer](https://github.com/ChainSkins/cs2-3d-viewer) (MIT). |
| Brilho perolado, purpurina e iridescência no material final | `src/weapon-effects.ts` | Adaptado de ChainSkins/cs2-3d-viewer, `src/lib/materials/weapon.ts` (MIT), que os portou do shader `csgo_weapon` do jogo. Comparados aqui com o shader instalado. |
| Conversão dos shaders | `extrair-shaders/` | Código nosso, com [ValveResourceFormat](https://github.com/ValveResourceFormat/ValveResourceFormat) (MIT) e SPIRV-Cross (Apache 2.0) como dependências NuGet. |

O aviso MIT de ChainSkins está em `LICENSE-cs2-3d-viewer.txt` e tem de acompanhar o código adaptado.
