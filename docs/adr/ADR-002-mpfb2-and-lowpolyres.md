# ADR-002 — Migração para MPFB2 (`mpfb2`) com preservação de `lowpolyres`

- **Status:** aceito (2026-12-13)
- **Relacionado:** [ADR-001](ADR-001-style-packs.md)

## Contexto

O protótipo inicial de corpo realista (`makehuman` em ADR-001) carregava `assets/makehuman` via imports estáticos `?raw` no bundle (~8,9 MB inline), limitava-se a 24 targets macro de `hm08`, aplicava escultura facial procedural sobre a malha base de 13.380 vértices e dependia de textura sintética de até 512 px.

Com a disponibilidade dos dados oficiais CC0 do **MPFB2** (`makehumancommunity/mpfb2`), o objetivo passou a ser adotar a pipeline completa de morfologia do MPFB2 (subdivisão Catmull-Clark nível 1, biblioteca extensa de `.target.gz`, ancestria combinatória, máscaras 2048×2048 de SSS/regiões anatômicas e múltiplos presets de rig) sem remover o motor anterior de baixo custo computacional.

## Decisão

1. **Dois estilos coabitando sob `StyleModule` (`src/engine/styles/`)**:
   - **`mpfb2` (padrão e ativo no sorteio):** pipeline limpa em TypeScript que carrega sob demanda os assets CC0 de `public/assets/mpfb2/`, aplica `macro.json` + biblioteca `.target.gz` anatômica/facial/expressiva + assimetria por seed, avalia subdivisão Catmull-Clark nível 1 opcional (53.514 vértices soldados / 107.024 triângulos, mantendo costuras UV) e gera textura anatômica até 2048 px com máscaras `sss.png` e `mpfb_*.jpg`.
   - **`lowpolyres` (MakeHuman clássico preservado):** mantém a malha base `hm08` de 13.380 vértices, os 24 targets macro + escultura procedural e texturas de até 512 px como opção leve. Payloads legados com `artStyle: 'makehuman'` migram automaticamente para `'lowpolyres'`; `'voxel'`, `'highpoly'` e `'retro'` migram para `'mpfb2'`.
2. **Múltiplos rigs reais em `mpfb2`**: suporte aos 4 presets CC0 em `rigs/standard/` (`default`, `game_engine`, `game_engine_with_breast`, `mixamo`), mapeados para o esqueleto canônico (`HumanoidRig`) e interpolados por Catmull-Clark para os vértices subdivididos.
3. **Empacotamento assíncrono em `public/assets/mpfb2/`**: os arquivos CC0 são servidos como assets estáticos e descomprimidos no navegador (`DecompressionStream('gzip')` com detecção de cabeçalho `0x1f 0x8b`), enquanto testes em Node utilizam `testProvider.ts` síncrono (`zlib.gunzipSync`).
4. **Fronteira legal (Clean-room + CC0)**: apenas arquivos de dados CC0 1.0 (`src/mpfb/data/`) foram incorporados; nenhum código Python GPLv3 do MPFB2 foi copiado ou traduzido. Assets/targets anatômicos genitais e prévias `_images` foram excluídos do repositório.

## Consequências

- O bundle JavaScript de `mpfb2` não cresce com alvos morfológicos nem texturas pesadas; novos builds servem `dist/assets/mpfb2/` sob demanda.
- Personagens suportam a faixa etária `'baby'` (em `lowpolyres`, aproximada por fallback para `'child'` com fator de estatura reduzido) e parâmetros namespaced em `config.mpfb2`.
- Roupas, cabelos e acessórios compartilhados continuam consumindo exclusivamente `StyleModule` (`computeMetrics`, `computeFaceLandmarks`, `computeCraniumFit`).
