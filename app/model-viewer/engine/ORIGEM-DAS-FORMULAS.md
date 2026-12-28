# Origem das fórmulas

| O quê | Onde | De onde vem |
| --- | --- | --- |
| Pintura das armas, facas e luvas (cor, rugosidade, metal, normais, desgaste) | R2, pasta `shaders/v1` (fora do git) | Shaders `csgo_customweapon` e `csgo_customglove` do CS2 instalado, convertidos para WebGL por `prototipo-3d/extrair-shaders/`. São da Valve: não entram no repositório. |
| Ordem dos passos, parâmetros e sorteios do seed | `recipe.ts` | Lidos dos `.vcompmat` do jogo em cada skin; o código que os executa é nosso. |
| Gerador de números do seed | `rng.ts` | Adaptado de [ChainSkins/cs2-3d-viewer](https://github.com/ChainSkins/cs2-3d-viewer) (MIT). |
| Brilho perolado, purpurina e iridescência no material final | `weapon-effects.ts` | Adaptado de ChainSkins/cs2-3d-viewer, `src/lib/materials/weapon.ts` (MIT), que os portou do shader `csgo_weapon` do jogo. Comparados aqui com o shader instalado. |
| Ajuste de cor das luvas mais recentes (`MatrixColorTint2`, `MatrixColorCorrect2`) | `expression.ts` | Fórmula deduzida por nós. O jogo só dá o nome destas funções; foram afinadas a comparar com o site publicado. |
| Tecido e iridescência das galinhas | `pet.ts` | Lidos do shader `csgo_character` instalado e reescritos para three.js. A cor e o tom vêm das expressões de cada `.vmat`. |
| Contador StatTrak | `stattrak.ts` | Código nosso. O modelo e os algarismos são do jogo e ficam no R2, em `shaders/v1/stattrak`. |
| Ambientes, sombra de contacto e chão | `stage.ts`, `contact-shadow.ts` | Desenhados por código nosso, com o PMREM e o `Reflector` do three.js (MIT). Nenhuma imagem de terceiros. |
| Conversão dos shaders | `prototipo-3d/extrair-shaders/` | Código nosso, com [ValveResourceFormat](https://github.com/ValveResourceFormat/ValveResourceFormat) (MIT) e SPIRV-Cross (Apache 2.0) como dependências NuGet. |

O aviso MIT de ChainSkins está em `LICENSE-cs2-3d-viewer.txt` e tem de acompanhar o código adaptado.
