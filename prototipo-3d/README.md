# Protótipo do visualizador 3D

Página só local, em three.js, que pinta as skins a partir dos ficheiros extraídos do CS2. Não faz parte do site nem do build.

```bash
npx vite --config prototipo-3d/vite.config.ts
```

Abre em http://127.0.0.1:5330 e lê `~/Projects/cs2-lib/scripts/workdir/output` (muda com `CS2_LIB_DIR`).

Mostra as 2244 entradas do catálogo: armas, facas, luvas, agentes e galinhas. A lista só carrega imagens; o 3D é montado para a escolhida. O painel só mostra as variações que existem nesse item: desgaste dentro dos limites da skin, padrão (seed 0 a 1000), fases de Doppler e Gamma, StatTrak com contador, Souvenir, e a raça, cor e tom das galinhas. "Incompleta" marca os itens a que ainda falta algum efeito; o painel diz qual.

Parâmetros do endereço: `item`, `wear`, `seed`, `style` (cor da galinha), `kills` (contador StatTrak), `res=512`, `env` (`ceu`, `estudio`, `poente`), `mirror=0`, `shadows=0`, `yaw`, `pitch`, `t` (pára a animação) e `bare` (só o modelo).

## Antes da primeira vez

Os shaders de pintura do jogo não estão no repositório. São extraídos da instalação do CS2 (só leitura) para `gerado/`, em cerca de um segundo:

```bash
dotnet build -c Release prototipo-3d/extrair-shaders
npx tsx prototipo-3d/cobertura.ts --variantes | prototipo-3d/extrair-shaders/bin/Release/net10.0/extrair-shaders "<CS2>/game/csgo/shaders_vulkan_dir.vpk" prototipo-3d/gerado
```

O contador StatTrak também vem da instalação:

```bash
prototipo-3d/extrair-shaders/bin/Release/net10.0/extrair-shaders --stattrak "<CS2>/game/csgo/pak01_dir.vpk" prototipo-3d/gerado/stattrak
```

`npx tsx prototipo-3d/cobertura.ts` corre a receita de todas as skins e conta as que têm o shader de que precisam.

## Como pinta

- `src/recipe.ts` executa o `.vcompmat` da skin: que parâmetros e texturas entram, e o que o seed sorteia.
- `src/composite.ts` corre o shader do jogo com esses parâmetros e `src/paint.ts` guarda a cor e a rugosidade/metal em duas texturas, uma vez por skin.
- `src/weapon-effects.ts` junta o que depende do ângulo: brilho perolado, purpurina e iridescência.
- `src/glove.ts` corre `csgo_customglove` quatro vezes por mão: cor, normais, metal e oclusão.
- `src/pet.ts` monta o material das galinhas a partir das expressões do `.vmat`, com a cor e o tom escolhidos.
- `src/stattrak.ts` põe o contador no sítio que cada modelo reserva para ele.
- `src/stage.ts` desenha o palco: ambientes, sombras e chão espelhado. Os três ambientes são desenhados por código e passam por PMREM; não há nenhum HDR descarregado.
- `isLegacyModel` escolhe `body_legacy`; as facas só têm essa malha. O resto usa `body_hd`.
- Os GLB das armas e galinhas só trazem texturas de 4x4 a marcar o lugar: as verdadeiras vêm do material. Os agentes trazem as deles.

## Origem do código

Ver [ORIGEM-DAS-FORMULAS.md](ORIGEM-DAS-FORMULAS.md). Parte foi adaptada de [ChainSkins/cs2-3d-viewer](https://github.com/ChainSkins/cs2-3d-viewer) (MIT, ver `LICENSE-cs2-3d-viewer.txt`). Os modelos, texturas e shaders são da Valve e não entram neste repositório.
