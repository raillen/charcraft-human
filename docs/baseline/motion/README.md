# Baseline — movimento e encaixe

Esta rodada valida as correções que afetavam a leitura do personagem em animação.

## O que foi verificado

- **Peito/busto:** o torso da roupa agora é convertido do espaço do quadril para o espaço global do rig antes do skinning. A regressão `top torso and chest stay in anatomical rest space` impede que ele volte a aparecer na região dos pés.
- **Torso e mangas:** torso, detalhes da roupa, pélvis e mangas compartilham o mesmo esqueleto. Ombro, cotovelo, quadril e joelho não ficam mais em sistemas de coordenada diferentes.
- **Saia/vestido:** a saia é um `SkinnedMesh` com peso gradual entre quadril, coxa e canela. Depois do skinning, o shader empurra o tecido para fora de cápsulas das pernas. A barra tem mais subdivisão axial para não abrir triângulos entre a perna e o tecido.
- **Calça:** a perna/calça contínua mantém blending maior no encaixe do quadril, eliminando o degrau visual na passada.
- **Cabelo e capa:** movimento secundário amortecido, com peso zero na raiz e máximo nas pontas. A capa também é skinned pelo torso e tem colisão com as pernas.
- **Shaders:** o caminho Hand Painted e o Standard foram capturados sem erros de console.

## Capturas

| Arquivo | Caso |
|---|---|
| `chest-skirt-walk.jpeg` | Peito/busto no lugar, saia longa em caminhada |
| `pants-walk.jpeg` | Calça cargo contínua em caminhada |
| `cape-run-a.jpeg` / `cape-run-b.jpeg` | Capa em dois instantes da corrida |
| `hair-run-a.jpeg` / `hair-run-b.jpeg` | Rabo de cavalo em dois instantes da corrida |
| `skirt-standard.jpeg` | Colisão da saia no shader Standard |

Métricas e limites desta validação estão em `../motion-after.json`.

## Reprodução

1. `bun run dev`
2. Abra `http://localhost:3000`.
3. Use `window.__POLYFORGE_TEST__`:
   - `loadPreset('preset_urban_fem', 'threeQuarter')`
   - ajuste `top.style = 'tshirt'`, `bottom.style = 'skirt_long'`
   - `setPoseCase('walk')` e `setAnimTime(0.28)`
4. Para a capa, use `preset_hq_knight`, câmera `side`, `setPoseCase('run')` e compare `setAnimTime(0.12)` com `setAnimTime(0.34)`.
5. Para o cabelo, use `preset_urban_fem`, `hair.style = 'ponytail'`, câmera `side` e compare `setAnimTime(0.12)` com `setAnimTime(0.28)`.

A suíte desta rodada tem **103 testes** passando. `bun run lint` e `bun run build` também passam.

## Limites

- É física secundária procedural, não simulação de tecido/cabelo em tempo real com colisão completa.
- O movimento secundário não está gravado como curvas nas animações GLB/glTF exportadas.
- A qualidade visual geral da geometria ainda é um trabalho separado; esta baseline não afirma que todos os assets deixaram de parecer primitivas.
