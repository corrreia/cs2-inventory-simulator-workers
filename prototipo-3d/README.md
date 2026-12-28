# Protótipo do visualizador 3D

Página só local, em three.js, que pinta as skins a partir dos ficheiros extraídos do CS2. Não faz parte do site nem do build.

```bash
npx vite --config prototipo-3d/vite.config.ts
```

Abre em http://127.0.0.1:5330 e lê `~/Projects/cs2-lib/scripts/workdir/output` (muda com `CS2_LIB_DIR`). Parâmetros: `item`, `wear`, `seed`, `res=512`, `yaw`, `t` (pára a animação), `bare` (sem painel).

`npx tsx prototipo-3d/cobertura.ts` corre a receita de todas as skins e conta o que falta desenhar.

## Como pinta

- `src/recipe.ts` executa o `.vcompmat` da skin: que parâmetros e texturas entram, e o que o seed sorteia.
- `src/paint.ts` e `src/paint-glsl.ts` desenham a cor e a rugosidade/metal em duas texturas, uma vez por skin.
- `isLegacyModel` escolhe `body_legacy`; as facas só têm essa malha. O resto usa `body_hd`.
- Os GLB das armas e galinhas só trazem texturas de 4x4 a marcar o lugar: as verdadeiras vêm do material. Os agentes trazem as deles.

## Origem do código

As fórmulas de pintura e o gerador de números foram adaptados de [ChainSkins/cs2-3d-viewer](https://github.com/ChainSkins/cs2-3d-viewer) (MIT, ver `LICENSE-cs2-3d-viewer.txt`). Esse projeto diz que as portou dos shaders do jogo, que são da Valve. Os modelos e texturas também são da Valve e não entram neste repositório.
