# Baseline visual — Fase 6 (28/11/2026)

Capturas geradas a partir do app em `http://localhost:3000`, com:

- `GENERATOR_VERSION = 3` (streams independentes por módulo + arquétipos de silhueta + temas de cor);
- shader `hand_painted`;
- iluminação `studio` e fundo `#EAECEF`;
- câmera `threeQuarter`;
- interface oculta (`H`) para deixar apenas o viewport;
- viewport de 634 × 652 px (Intel HD Graphics 4000, ANGLE/Mesa).

| Seed | Arquivo | Observações |
| --- | --- | --- |
| `PF-YNTR-2AAM` | `PF-YNTR-2AAM.jpeg` | Fedora, camiseta, macacão; pernas ocultas sob calça comprida + botas; tronco filtrado |
| `PF-7NF3-TPYH` | `PF-7NF3-TPYH.jpeg` | Moicano, colete, cachecol; sem cobertura de pernas |
| `PF-NMGB-WJ3E` | `PF-NMGB-WJ3E.jpeg` | Bandana facial com tecido e bainhas; boné; calça com cós/carcela + botas |
| `PF-274H-U3BE` | `PF-274H-U3BE.jpeg` | Chapéu de mago, bandana, túnica e saia; pernas visíveis |
| `PF-FUE6-5JYZ` | `PF-FUE6-5JYZ.jpeg` | Gorro, bandana, óculos, suéter e calça; pernas ocultas |

Métricas completas, presets e comparação Standard/Hand Painted/Clay: `../phase6-after.json`.

A suíte tem 72 testes de unidade; a calça usa cós/carcela/passantes, jaquetas/coletes têm abertura frontal real, torso/mangas/pernas/mãos são filtrados por cobertura e a seção de seed mostra o DNA (arquétipo · tema).

## Como reproduzir

1. `bun run dev`
2. Abra o app e use o console do navegador:

```js
window.__POLYFORGE_TEST__.loadSeed('PF-YNTR-2AAM', 'threeQuarter');
```

3. Pressione `H` para ocultar a interface e capture o viewport.
4. Para o preset: `window.__POLYFORGE_TEST__.loadPreset('preset_explorer_hq')`.

O harness e as métricas são determinísticos para a mesma versão do gerador. As capturas são evidência de revisão, não um gate de igualdade pixel a pixel entre GPUs.
