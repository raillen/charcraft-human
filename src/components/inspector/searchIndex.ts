import { AccordionId } from './sectionMeta';
import { InspectorTabId, tabForSection } from './tabs';

/** One global-search destination: a tab + accordion section, plus the control
 *  label used for focus/highlight when one is known. */
export interface SearchTarget {
  tab: InspectorTabId;
  section: AccordionId;
  /** Display label, also the `data-focus-label` of the target control. */
  label: string;
  keywords: string;
}

function target(section: AccordionId, label: string, keywords = ''): SearchTarget {
  return { tab: tabForSection(section), section, label, keywords: `${label} ${keywords}` };
}

/**
 * Curated search index over tabs, sections and their main controls.
 * Labels must match the `label` props rendered by the section controls so the
 * inspector can find the live DOM node via `data-focus-label`.
 */
export const SEARCH_TARGETS: readonly SearchTarget[] = [
  target('assetType', 'Tipo de asset', 'categoria humano criatura'),
  target('artStyle', 'Estilo artístico', 'mpfb2 lowpolyres makehuman realista'),
  target('presets', 'Presets e seeds', 'seed dna paleta preset salvar importar json'),
  target('body', 'Corpo', 'personagem'),
  target('body', 'Apresentação', 'feminina neutra masculina gênero'),
  target('body', 'Faixa etária', 'idade bebê criança jovem adulto idoso baby'),
  target('body', 'Tom de pele', 'pele cor skin'),
  target('body', 'Peles MakeHuman (79)', 'pele textura makehuman cc-by cc0 skin'),
  target('body', 'Proxymesh de Corpo (MakeHuman)', 'proxy topologia retopologia malha'),
  target('body', 'Morphs Corporais & Mãos (MakeHuman)', 'morph target braços mãos makehuman'),
  target('body', 'Altura', 'altura height escala proporção'),
  target('body', 'Peso corporal', 'peso'),
  target('body', 'Fenótipo Africano', 'mpfb2 ancestry africano fenotipo'),
  target('body', 'Fenótipo Asiático', 'mpfb2 ancestry asiático fenotipo'),
  target('body', 'Fenótipo Caucasiano', 'mpfb2 ancestry caucasiano fenotipo'),
  target('body', 'Proporções ideais', 'mpfb2 proportions macro'),
  target('body', 'Tamanho do busto (Cup)', 'mpfb2 breast cup busto'),
  target('body', 'Firmeza do busto', 'mpfb2 breast firmness busto'),
  target('body', 'Largura dos ombros', 'ombros tronco'),
  target('body', 'Largura do quadril', 'quadril hips'),
  target('body', 'Volume dos glúteos', 'glúteos'),
  target('body', 'Comprimento das pernas', 'pernas membros'),
  target('body', 'Largura da cintura', 'cintura waist'),
  target('body', 'Morfologia da criatura', 'criatura minotauro fauno lobisomem naga sereia serpente tritão hibrido'),
  target('body', 'Tipo de pernas', 'pernas digitigrade casco pata bestial minotauro fauno lobisomem'),
  target('body', 'Cauda', 'cauda rabo bovina lobo serpente sereia naga'),
  target('body', 'Padrão de pele', 'escamas pelo listras manchas quitina textura criatura'),
  target('head', 'Cabeça', 'crânio formato'),
  target('head', 'Formato craniano (MPFB2)', 'crânio cabeça oval'),
  target('head', 'Largura da mandíbula', 'mandíbula jaw queixo'),
  target('head', 'Largura do rosto', 'rosto faceWidth'),
  target('head', 'Tamanho do nariz', 'nariz nose'),
  target('head', 'Assimetria facial natural', 'mpfb2 asymmetry'),
  target('head', 'Focinho', 'focinho snout animal lobo touro monstro'),
  target('head', 'Presas', 'presas dentes fang tusk'),
  target('head', 'Chifres', 'chifres galhada crista touro carneiro demonio cervo'),
  target('head', 'Orelhas bestiais', 'orelhas elfo lobo felina bovina barbatana nadadeira'),
  target('head', 'Morphs Faciais & Criatura (MakeHuman)', 'morph animal elfo focinho orelha visema expressão'),
  target('eyes', 'Olhos e expressões', 'olhos expressão'),
  target('eyes', 'Expressão facial', 'expressão feliz triste emotion'),
  target('eyes', 'Olhos 3D & Íris (Pack)', 'olho iris cílios sobrancelha dentes língua makehuman'),
  target('eyes', 'Estilo dos olhos', 'olhos eye'),
  target('eyes', 'Cor da íris', 'olho cor íris'),
  target('eyes', 'Formato da pupila', 'pupila fenda cabra horizontal vertical brilho glow'),
  target('eyes', 'Sobrancelhas', 'sobrancelha eyebrow'),
  target('eyes', 'Boca', 'boca lábios mouth'),
  target('face', 'Rosto', 'detalhes faciais'),
  target('face', 'Maquiagem / Pintura', 'maquiagem makeup'),
  target('face', 'Barba e bigode', 'barba facial hair'),
  target('face', 'Barba e Bigode 3D (Pack MakeHuman)', 'barba bigode 3d pack makehuman'),
  target('face', 'Sardas', 'sardas freckles'),
  target('face', 'Cicatrizes', 'cicatriz scar'),
  target('hair', 'Cabelo', 'penteado hair'),
  target('hair', 'Cabelos MakeHuman', 'penteado cabelo hair pack material makehuman'),
  target('hair', 'Cor fallback', 'cabelo cor'),
  target('top', 'Roupas superiores', 'top camisa vestido traje'),
  target('top', 'Peça superior', 'roupa blusa vestido traje pack'),
  target('bottom', 'Roupas inferiores', 'calça saia íntima bottom pack'),
  target('footwear', 'Calçados', 'tênis bota sapato calçado footwear pack'),
  target('footwear', 'Calçados MakeHuman', 'tênis bota sapato calçado'),
  target('accessories', 'Acessórios', 'chapéu óculos luva máscara mochila acessório'),
  target('accessories', 'Chapéu / Capacete', 'chapéu óculos luvas máscara acessório'),
  target('materials', 'Materiais e texturas', 'textura resolução material'),
  target('materials', 'Resolução de textura', 'texture resolução 512 1024 2048'),
  target('materials', 'Densidade poligonal', 'polígono malha densidade'),
  target('shader', 'Shaders', 'shader toon cel pbr render'),
  target('shader', 'Shader ativo', 'shader render estilo'),
  target('rig', 'Rigging e poses', 'rig pose esqueleto animação'),
  target('rig', 'Esqueleto base (MPFB2)', 'rig preset mixamo game engine ossos'),
  target('rig', 'Pose estática', 'pose tpose apose'),
  target('rig', 'Animação procedural', 'animação idle walk run clipe'),
  target('rig', 'Checagem de Animação & IK', 'checagem teste ik cabeça pescoço braços mãos pernas pés'),
  target('rig', 'Influência dos Bones (Skinning)', 'influencia bones pesos skinning mapa calor heatmap suavizacao'),
  target('rig', 'Biblioteca Cinevva CC0 (359)', 'cinevva animação motion clip combate locomoção'),
  target('rig', 'Poses BVH MakeHuman (41)', 'pose bvh makehuman sentar parado'),
  target('export', 'Exportação', 'exportar glb obj json png download creditos'),
];

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function searchTargets(query: string, limit = 8): SearchTarget[] {
  const normalized = normalize(query);
  if (!normalized) return [];
  const terms = normalized.split(/\s+/);
  return SEARCH_TARGETS.filter((entry) => {
    const haystack = normalize(entry.keywords);
    return terms.every((term) => haystack.includes(term));
  }).slice(0, limit);
}
