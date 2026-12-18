import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import * as XLSX from 'xlsx';

const CAMPUSES = {
  sede: {
    label: 'Campus Sede (Bodocongó)',
    file: './mapas/osm/ufcg_sede.geojson',
    center: { lon: -35.9092, lat: -7.2142 }
  }
};

// --- Setup Three.js ---
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
// Neblina clara na cor do horizonte (esconde a borda do chão ao longe)
const HORIZON_COLOR = 0xcfdbe6;
scene.background = new THREE.Color(HORIZON_COLOR);
scene.fog = new THREE.Fog(HORIZON_COLOR, 750, 2400);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 20000);
camera.position.set(0, 320, 380);

// Mobile-first: assume viewport compacto e toque por padrão; aprimora em desktop/mouse fino
const desktopMq = window.matchMedia('(min-width: 769px)');
const finePointerMq = window.matchMedia('(hover: hover) and (pointer: fine)');
const isDesktopLayout = () => desktopMq.matches;
const isMobileLayout = () => !desktopMq.matches;
const isHighEndDesktop = desktopMq.matches && finePointerMq.matches;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isHighEndDesktop ? 2 : 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
container.appendChild(renderer.domElement);
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 25;
controls.maxDistance = 1200;
controls.touches = {
  ONE: THREE.TOUCH.ROTATE,
  TWO: THREE.TOUCH.DOLLY_PAN
};

// --- Céu e sol (manhã clara, sol a leste-nordeste) ---
const SUN_ELEVATION = 52; // graus acima do horizonte
const SUN_AZIMUTH = 60;   // graus a partir do norte, sentido horário
const sunDir = new THREE.Vector3().setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - SUN_ELEVATION),
  THREE.MathUtils.degToRad(180 - SUN_AZIMUTH) // norte = -Z na projeção usada
);

const sky = new Sky();
sky.scale.setScalar(15000);
sky.material.uniforms.turbidity.value = 4;
sky.material.uniforms.rayleigh.value = 1.2;
sky.material.uniforms.mieCoefficient.value = 0.004;
sky.material.uniforms.mieDirectionalG.value = 0.8;
sky.material.uniforms.sunPosition.value.copy(sunDir);
scene.add(sky);

// Iluminação ambiente refletida do próprio céu (materiais PBR ficam naturais)
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(1000);
envSky.material.uniforms.turbidity.value = 4;
envSky.material.uniforms.rayleigh.value = 1.2;
envSky.material.uniforms.mieCoefficient.value = 0.004;
envSky.material.uniforms.mieDirectionalG.value = 0.8;
envSky.material.uniforms.sunPosition.value.copy(sunDir);
envScene.add(envSky);
scene.environment = pmrem.fromScene(envScene).texture;
scene.environmentIntensity = 0.55;

// --- Luzes ---
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x9a8a6a, 0.45);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff1dc, 2.6);
dirLight.position.copy(sunDir).multiplyScalar(900);
dirLight.castShadow = true;
const shadowSize = isHighEndDesktop ? 4096 : 2048;
dirLight.shadow.mapSize.set(shadowSize, shadowSize);
dirLight.shadow.camera.near = 100;
dirLight.shadow.camera.far = 2200;
const d = 650;
dirLight.shadow.camera.left = -d;
dirLight.shadow.camera.right = d;
dirLight.shadow.camera.top = d;
dirLight.shadow.camera.bottom = -d;
dirLight.shadow.bias = -0.0004;
dirLight.shadow.normalBias = 0.6;
dirLight.shadow.radius = 3;
scene.add(dirLight);

// --- Texturas PBR (ambientCG, CC0) em ./mapas/texturas/pbr/<id>/ ---
const PBR_DIR = './mapas/texturas/pbr';
const pbrLoader = new THREE.TextureLoader();
function loadPbrTexture(id, file, repeat, srgb = false) {
  const t = pbrLoader.load(`${PBR_DIR}/${id}/${file}`);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = MAX_ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** repeat: 1 para geometrias com UV já em "ladrilhos"; 1/tamanho(m) para UV em metros. */
function makePbrMaterial(id, { repeat = 1, color = 0xffffff, normalScale = 1, roughness = 1, ...rest } = {}) {
  return new THREE.MeshStandardMaterial({
    map: loadPbrTexture(id, 'color.jpg', repeat, true),
    normalMap: loadPbrTexture(id, 'normal.jpg', repeat),
    roughnessMap: loadPbrTexture(id, 'roughness.jpg', repeat),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    color,
    roughness,
    metalness: 0,
    ...rest
  });
}

// --- Chão base: entorno urbano (fora do campus) ---
const GROUND_SIZE = 9000;
// Cor clara e quente; da textura só aproveita o relevo e a rugosidade (a cor média dela é escura demais)
const groundMat = makePbrMaterial('Asphalt033', { repeat: GROUND_SIZE / 14, color: 0xc4bcab, normalScale: 0.5 });
groundMat.map = null;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.2;
ground.receiveShadow = true;
scene.add(ground);

// --- Estado da cena ---
let campusGroup = new THREE.Group();
scene.add(campusGroup);

let buildingMeshes = [];
let currentCampusKey = 'sede';
let hoveredMesh = null;
let selectedMesh = null;
let cameraTargetAnim = null;
let texturesEnabled = true;
const textureLoader = new THREE.TextureLoader();

// --- Materiais dos Prédios (Sólidos e Texturas Reais da UFCG) ---
const matDefault = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.05 });
const matNamed = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.55, metalness: 0.08 });
const matHighlight = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.1 });
const matSelected = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4, metalness: 0.1 });
const matEdge = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.35 });

function createRoofTexture(baseColor) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 128; i += 16) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const roofLightMat = new THREE.MeshStandardMaterial({ map: createRoofTexture('#cbd5e1'), roughness: 0.85 });

// --- Nomes oficiais dos prédios ---
// Vêm do mapa oficial da UFCG (mapas/oficiais/Campina_Grande_Horizontal.pdf, Prefeitura Universitária),
// associados aos contornos do OSM por ferramentas/mapa_oficial/. Os nomes do OSM não são exibidos.
const OFFICIAL_NAMES_URL = './mapas/oficiais/nomes_oficiais.json';
const SECTOR_LABEL = { A: 'Setor A', B: 'Setor B', C: 'Setor C', E: 'Setor Esportivo' };
// Ajustes conferidos pela PU (prédios inexistentes, nomes e alturas); têm prioridade sobre os nomes oficiais
const MANUAL_ADJUSTMENTS_URL = './mapas/oficiais/ajustes_manuais.json';
let officialNames = {};
let removedBuildings = new Set();
let heightOverrides = {};
let manualNamedIds = new Set();
let extraFeatures = []; // pisos e caminhos que não estão no OSM (GeoJSON em lon/lat do Campus Sede)

async function loadOfficialNames() {
  try {
    const res = await fetch(OFFICIAL_NAMES_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    officialNames = (await res.json()).predios || {};
  } catch (err) {
    console.warn('Não foi possível carregar os nomes oficiais; os prédios ficarão sem nome.', err);
    officialNames = {};
  }
  try {
    const res = await fetch(MANUAL_ADJUSTMENTS_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const adj = await res.json();
    removedBuildings = new Set(Object.keys(adj.remover || {}));
    heightOverrides = adj.alturas || {};
    manualNamedIds = new Set(Object.keys(adj.nomes || {}));
    extraFeatures = Array.isArray(adj.extras) ? adj.extras : [];
    Object.assign(officialNames, adj.nomes || {});
  } catch (err) {
    console.warn('Não foi possível carregar os ajustes manuais dos prédios.', err);
  }
}

// Nome exibido: os nomes oficiais distintos daquele prédio, unidos por " / "
function officialDisplayName(entries) {
  return [...new Set(entries.map((e) => e.nome))].join(' / ');
}

// --- Prédios sem textura (visual de maquete) ---
// As fotos de fachada (predios.json + mapas/texturas/predios/) ficam guardadas para depois:
// basta trocar para true para religar.
const USE_FACADE_TEXTURES = false;
const matWallPlain = new THREE.MeshStandardMaterial({ color: 0xeeebe4, roughness: 0.85, metalness: 0 });
const matRoofPlain = new THREE.MeshStandardMaterial({ color: 0xcdc9c1, roughness: 0.9, metalness: 0 });
const plainBuildingMat = [matRoofPlain, matWallPlain]; // grupos do ExtrudeGeometry: 0 = tampas, 1 = paredes

// --- Fachadas por prédio (configuradas em ./mapas/texturas/predios.json) ---
// Só prédios com foto confirmada recebem imagem real; os demais usam a fachada neutra gerada abaixo.
const FACADE_CONFIG_URL = './mapas/texturas/predios.json';
const FLOOR_HEIGHT = 3.6;
const NEUTRAL_MODULE_WIDTH = 4;
let facadeConfig = { estilos: {}, predios: [] };
const facadeByOsmId = new Map();
const facadeByName = new Map();
const facadeMaterialCache = new Map();

async function loadFacadeConfig() {
  try {
    const res = await fetch(FACADE_CONFIG_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    facadeConfig = await res.json();
  } catch (err) {
    console.warn('Não foi possível carregar predios.json; todos os prédios usarão a fachada neutra.', err);
    facadeConfig = { estilos: {}, predios: [] };
  }
  facadeConfig.estilos = facadeConfig.estilos || {};
  for (const entry of facadeConfig.predios || []) {
    if (entry.osm) facadeByOsmId.set(entry.osm, entry);
    if (entry.nome) facadeByName.set(entry.nome.toLowerCase(), entry);
  }
}

function findFacadeEntry(feature) {
  const props = feature.properties || {};
  const osmId = feature.id || props['@id'];
  if (osmId && facadeByOsmId.has(osmId)) return facadeByOsmId.get(osmId);
  if (props.name) return facadeByName.get(props.name.toLowerCase()) || null;
  return null;
}

// Fachada genérica: um módulo de 4 m com uma faixa de janelas por pavimento
function createNeutralFacadeTexture(floors) {
  const floorPx = 96;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = floorPx * floors;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#cdc8bd';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let f = 0; f < floors; f++) {
    const y0 = f * floorPx;
    ctx.fillStyle = '#b3aea3';
    ctx.fillRect(0, y0, canvas.width, 7); // laje / viga
    ctx.fillStyle = '#3b4656';
    ctx.fillRect(14, y0 + 26, 100, 40); // janela
    ctx.strokeStyle = '#e5e2da';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, y0 + 26, 100, 40);
    ctx.beginPath();
    ctx.moveTo(64, y0 + 26);
    ctx.lineTo(64, y0 + 66);
    ctx.stroke();
  }
  ctx.fillStyle = '#a9a398';
  ctx.fillRect(0, 0, 4, canvas.height); // pilar
  ctx.fillRect(canvas.width - 4, 0, 4, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function getFacadeStyle(key) {
  const style = facadeConfig.estilos[key];
  if (!style) {
    if (key !== 'neutro') console.warn(`Estilo de fachada "${key}" não existe em predios.json; usando neutro.`);
    return { tipo: 'neutro' };
  }
  return style;
}

// Largura (m) de uma repetição horizontal; 0 = imagem esticada uma vez na parede inteira
function getStyleModuleWidth(key) {
  const style = getFacadeStyle(key);
  if (style.tipo === 'neutro' || (!style.arquivo && !style.cor)) return NEUTRAL_MODULE_WIDTH;
  if (style.cor) return 0;
  return style.larguraModulo > 0 ? style.larguraModulo : 0;
}

function getStyleMaterial(key, floors) {
  const style = getFacadeStyle(key);
  const isNeutral = style.tipo === 'neutro' || (!style.arquivo && !style.cor);
  const cacheKey = isNeutral ? `neutro:${floors}` : key;
  if (facadeMaterialCache.has(cacheKey)) return facadeMaterialCache.get(cacheKey);

  let mat;
  if (isNeutral) {
    mat = new THREE.MeshStandardMaterial({ map: createNeutralFacadeTexture(floors), roughness: 0.85, metalness: 0.02 });
  } else if (style.cor) {
    mat = new THREE.MeshStandardMaterial({ color: style.cor, roughness: 0.85, metalness: 0.02 });
  } else {
    const tex = textureLoader.load(style.arquivo);
    tex.wrapS = style.larguraModulo > 0 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0.03 });
  }
  facadeMaterialCache.set(cacheKey, mat);
  return mat;
}

// Orientação da face externa no espaço do Shape (+x = leste, +y = norte)
function wallDirection(nx, ny) {
  const ang = (Math.atan2(nx, ny) * 180) / Math.PI; // 0 = norte, 90 = leste
  if (ang >= -45 && ang < 45) return 'N';
  if (ang >= 45 && ang < 135) return 'L';
  if (ang >= -135 && ang < -45) return 'O';
  return 'S';
}

/**
 * Reescreve UVs e grupos das paredes de um ExtrudeGeometry (antes de rotacionar) para que cada
 * parede use o estilo da sua orientação. Paredes vizinhas colineares formam uma só faixa contínua,
 * e a imagem fica da esquerda para a direita para quem olha a parede de fora.
 * Retorna o array de materiais [telhado, ...estilos].
 */
function applyFacadeLayout(geo, height, entry, floors) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const capGroups = geo.groups.filter((g) => g.materialIndex === 0);
  const sideGroup = geo.groups.find((g) => g.materialIndex === 1);
  const materials = [roofLightMat];
  if (!sideGroup) return materials;

  // 1. Uma entrada por parede (quad = 6 vértices: a, b, d, b, c, d)
  const quads = [];
  for (let q = sideGroup.start; q < sideGroup.start + sideGroup.count; q += 6) {
    const nx = nor.getX(q);
    const ny = nor.getY(q);
    const dir = wallDirection(nx, ny);
    const styleKey = entry?.paredes?.[dir] || entry?.fachada || 'neutro';
    quads.push({ q, nx, ny, styleKey });
  }

  // 2. Agrupa paredes consecutivas colineares com o mesmo estilo
  const runs = [];
  for (const quad of quads) {
    const run = runs[runs.length - 1];
    if (run && run.styleKey === quad.styleKey && run.nx * quad.nx + run.ny * quad.ny > 0.995) {
      run.quads.push(quad);
    } else {
      runs.push({ styleKey: quad.styleKey, nx: quad.nx, ny: quad.ny, quads: [quad] });
    }
  }

  const h = Math.max(1, height);
  const matIndexByStyle = new Map();
  const groups = capGroups.map((g) => ({ ...g }));

  for (const run of runs) {
    let mi = matIndexByStyle.get(run.styleKey);
    if (mi === undefined) {
      mi = materials.length;
      materials.push(getStyleMaterial(run.styleKey, floors));
      matIndexByStyle.set(run.styleKey, mi);
    }

    // Eixo "direita" de quem está do lado de fora olhando para a parede
    const rx = -run.ny;
    const ry = run.nx;
    let minP = Infinity;
    let maxP = -Infinity;
    for (const { q } of run.quads) {
      for (let v = q; v < q + 6; v++) {
        const p = pos.getX(v) * rx + pos.getY(v) * ry;
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
    }
    const wallLen = maxP - minP;
    const moduleW = getStyleModuleWidth(run.styleKey);
    const uMax = moduleW > 0 ? Math.max(1, Math.round(wallLen / moduleW)) : 1;

    for (const { q } of run.quads) {
      for (let v = q; v < q + 6; v++) {
        const p = pos.getX(v) * rx + pos.getY(v) * ry;
        const u = wallLen > 1e-6 ? ((p - minP) / wallLen) * uMax : 0;
        uv.setXY(v, u, pos.getZ(v) / h);
      }
      const last = groups[groups.length - 1];
      if (last && last.materialIndex === mi && last.start + last.count === q) last.count += 6;
      else groups.push({ start: q, count: 6, materialIndex: mi });
    }
  }

  geo.clearGroups();
  for (const g of groups) geo.addGroup(g.start, g.count, g.materialIndex);
  uv.needsUpdate = true;
  return materials;
}

function getFacadeCredits(entry) {
  if (!entry) return [];
  const keys = new Set([entry.fachada, ...Object.values(entry.paredes || {})].filter(Boolean));
  const credits = new Set();
  for (const key of keys) {
    const style = facadeConfig.estilos[key];
    if (style && style.autor) credits.add(`${style.autor} (${style.licenca || 'licença não informada'})`);
  }
  return [...credits];
}

// Texturas recortadas por UV diretamente de ./mapas/texturas/fachadas/Entrada.png (1716x630)
function loadCroppedTexture(path, x0, y0, x1, y1, imgW, imgH) {
  const tex = textureLoader.load(path);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set((x1 - x0) / imgW, (y1 - y0) / imgH);
  tex.offset.set(x0 / imgW, 1 - y1 / imgH);
  return tex;
}

const entradaWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
const entradaBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d3582, roughness: 0.55 });
const entradaGlassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.6 });

const entradaLeftFrontTex = new THREE.MeshStandardMaterial({
  map: loadCroppedTexture('./mapas/texturas/fachadas/Entrada.png', 348, 206, 596, 360, 1716, 630),
  roughness: 0.65
});
const entradaRightFrontTex = new THREE.MeshStandardMaterial({
  map: loadCroppedTexture('./mapas/texturas/fachadas/Entrada.png', 1326, 202, 1584, 368, 1716, 630),
  roughness: 0.65
});

// BoxGeometry material order: [+x, -x, +y, -y, +z (frente), -z (verso)]
const matPortariaLeftTextured = [
  entradaWhiteMat, entradaWhiteMat, entradaWhiteMat, entradaWhiteMat,
  entradaLeftFrontTex, entradaLeftFrontTex
];
const matPortariaRightTextured = [
  entradaBlueMat, entradaBlueMat, entradaBlueMat, entradaBlueMat,
  entradaRightFrontTex, entradaRightFrontTex
];
const matPortariaRoofTextured = entradaWhiteMat;
const matPortariaGuardTextured = entradaBlueMat;

// --- Pisos (texturas PBR fotográficas CC0) ---
// Ruas e calçadas: UV já em "ladrilhos" (addRoadRibbon divide por tileSizeMeters) -> repeat 1.
// Áreas (ShapeGeometry): UV em metros -> repeat 1/tamanho do ladrilho.
const COBBLE_TILE = 1.6;   // m por repetição do paralelepípedo
const SIDEWALK_TILE = 3.0;
const ASPHALT_TILE = 7.0;
const matCobbleRoad = makePbrMaterial('PavingStones070', { color: 0xe7e1d6, normalScale: 1.2 });
const matCobbleParking = makePbrMaterial('PavingStones070', { repeat: 1 / COBBLE_TILE, color: 0xdcd6ca, normalScale: 1.1 });
const matSidewalk = makePbrMaterial('PavingStones136', { color: 0xe2ddd3, normalScale: 0.8 });
const matAsphaltRoad = makePbrMaterial('Road012A', { color: 0xb5b5b5, normalScale: 0.8 });
const matYellowCurb = new THREE.MeshStandardMaterial({ color: 0xd4a72c, roughness: 0.82 });

// Pisos de áreas (UV em metros)
const matCampusGround = makePbrMaterial('Ground037', { repeat: 1 / 13, color: 0xd8cfae, normalScale: 0.9 });
const matConcrete = new THREE.MeshStandardMaterial({ color: 0xcfccc4, roughness: 0.95, metalness: 0 });
const matGrass = makePbrMaterial('Grass004', { repeat: 1 / 4, color: 0xc9cf98, normalScale: 0.8 });
const matWood = makePbrMaterial('Grass004', { repeat: 1 / 4, color: 0x8f9e62, normalScale: 0.8 });
const matScrub = makePbrMaterial('Ground037', { repeat: 1 / 6, color: 0xb7b48c, normalScale: 0.9 });
const matPitchGrass = makePbrMaterial('Grass004', { repeat: 1 / 3, color: 0xa9c98a, normalScale: 0.5 });
const matPitchDirt = new THREE.MeshStandardMaterial({ color: 0xb9895e, roughness: 0.95 });
const matPitchSand = new THREE.MeshStandardMaterial({ color: 0xe3d3a8, roughness: 1 });
const matTrack = new THREE.MeshStandardMaterial({ color: 0xa8563f, roughness: 0.9 });
const matCourt = new THREE.MeshStandardMaterial({ color: 0x6f8f7c, roughness: 0.75 });
const matWater = new THREE.MeshStandardMaterial({ color: 0x3d6e86, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.4 });

// Faixas pintadas do asfalto: camada transparente esticada na largura da via (u 0..1)
function createRoadMarkingsTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(240, 240, 235, 0.85)';
  ctx.fillRect(8, 0, 5, 256);     // bordo esquerdo
  ctx.fillRect(243, 0, 5, 256);   // bordo direito
  ctx.fillStyle = 'rgba(234, 179, 8, 0.9)';
  ctx.fillRect(125, 0, 6, 150);   // tracejado central
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = MAX_ANISO;
  return tex;
}
const matRoadMarkings = new THREE.MeshStandardMaterial({
  map: createRoadMarkingsTexture(),
  transparent: true,
  depthWrite: false,
  roughness: 0.7,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2
});

// Piso de cada área do OSM (null = não desenhar). y evita sobreposição entre camadas.
function pickAreaMaterial(props) {
  if (props.natural === 'water' || props.water) return { mat: matWater, y: 0.05 };
  if (props.amenity === 'university') return { mat: matCampusGround, y: 0.01 };
  if (props.amenity === 'parking') return { mat: matCobbleParking, y: 0.08 };
  // Pisos de pedestre (áreas cimentadas/pavimentadas): logo abaixo das calçadas (0.11)
  if (props['area:highway'] || (props.highway === 'pedestrian' && props.area === 'yes')) {
    return { mat: props.surface === 'concrete' ? matConcrete : matSidewalk, y: 0.09 };
  }
  if (props.leisure === 'track') return { mat: props.surface === 'grass' ? matPitchGrass : matTrack, y: 0.06 };
  if (props.leisure === 'pitch' || props.sport) {
    if (props.surface === 'grass' || (!props.surface && props.sport === 'soccer')) return { mat: matPitchGrass, y: 0.07 };
    if (props.surface === 'dirt') return { mat: matPitchDirt, y: 0.07 };
    if (props.surface === 'sand') return { mat: matPitchSand, y: 0.07 };
    return { mat: matCourt, y: 0.07 };
  }
  if (props.natural === 'wood') return { mat: matWood, y: 0.04 };
  if (props.natural === 'scrub') return { mat: matScrub, y: 0.04 };
  if (props.leisure || props.landuse === 'grass' || props.landuse === 'meadow') return { mat: matGrass, y: 0.04 };
  return null;
}

// Constrói uma malha 3D contínua de rua (com juntas arredondadas e meio-fio opcional)
function addRoadRibbon(pts, width, yLevel, material, tileSizeMeters, withYellowCurb = false, stretchU = false, withJoints = true, curbKeep = null) {
  if (pts.length < 2) return;

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const curbPositions = [];
  const curbNormals = [];
  const curbIndices = [];

  const halfW = width / 2;
  const curbW = 0.35;
  const curbH = 0.16;

  function pushQuad(posArr, normArr, uvArr, idxArr, p0, p1, p2, p3, u0, u1, v0, v1) {
    const base = posArr.length / 3;
    posArr.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
    for (let k = 0; k < 4; k++) normArr.push(0, 1, 0);
    if (uvArr) uvArr.push(u0, v0, u1, v0, u1, v1, u0, v1);
    // Winding CCW visto de cima (+Y)
    idxArr.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.05) continue;

    // Vetor perpendicular no plano XZ
    const nx = -dz / segLen;
    const nz = dx / segLen;

    const aL = { x: a.x + nx * halfW, y: yLevel, z: a.z + nz * halfW };
    const aR = { x: a.x - nx * halfW, y: yLevel, z: a.z - nz * halfW };
    const bR = { x: b.x - nx * halfW, y: yLevel, z: b.z - nz * halfW };
    const bL = { x: b.x + nx * halfW, y: yLevel, z: b.z + nz * halfW };

    const uSpan = stretchU ? 1 : width / tileSizeMeters;
    const vSpan = segLen / tileSizeMeters;
    pushQuad(positions, normals, uvs, indices, aL, aR, bR, bL, 0, uSpan, 0, vSpan);

    // Meio-fio amarelo nas duas bordas das ruas internas da UFCG, em pedaços de ~1,5 m:
    // pedaços que cairiam sobre outra via (cruzamentos) ou sobre o largo da portaria são omitidos.
    if (withYellowCurb) {
      const cy = yLevel + curbH;
      const pieces = Math.max(1, Math.ceil(segLen / 1.5));
      const at = (t, off) => ({ x: a.x + dx * t + nx * off, y: cy, z: a.z + dz * t + nz * off });
      for (let k = 0; k < pieces; k++) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        const tm = (t0 + t1) / 2;
        for (const side of [1, -1]) {
          const inner = halfW * side;
          const outer = (halfW + curbW) * side;
          const mid = at(tm, (halfW + curbW / 2) * side);
          if (curbKeep && !curbKeep(mid.x, mid.z)) continue;
          if (side === 1) {
            pushQuad(curbPositions, curbNormals, null, curbIndices, at(t0, outer), at(t0, inner), at(t1, inner), at(t1, outer));
          } else {
            pushQuad(curbPositions, curbNormals, null, curbIndices, at(t0, inner), at(t0, outer), at(t1, outer), at(t1, inner));
          }
        }
      }
    }
  }

  // Discos circulares nos vértices para suavizar curvas e cruzamentos
  const segs = 10;
  for (let i = 0; withJoints && i < pts.length; i++) {
    const p = pts[i];
    const centerIdx = positions.length / 3;
    positions.push(p.x, yLevel - 0.004, p.z);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
    for (let s = 0; s <= segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const cx = Math.cos(ang) * halfW;
      const cz = Math.sin(ang) * halfW;
      positions.push(p.x + cx, yLevel - 0.004, p.z + cz);
      normals.push(0, 1, 0);
      uvs.push(0.5 + cx / tileSizeMeters, 0.5 + cz / tileSizeMeters);
      if (s > 0) {
        // Winding CCW visto de cima (+Y)
        indices.push(centerIdx, centerIdx + s + 1, centerIdx + s);
      }
    }
  }

  if (positions.length > 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    campusGroup.add(mesh);
  }

  if (curbPositions.length > 0) {
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
    cGeo.setAttribute('normal', new THREE.Float32BufferAttribute(curbNormals, 3));
    cGeo.setIndex(curbIndices);
    const cMesh = new THREE.Mesh(cGeo, matYellowCurb);
    cMesh.receiveShadow = true;
    campusGroup.add(cMesh);
  }
}

// Gerador de UVs próprio para ExtrudeGeometry (mantém fachadas em pé e proporcionais em metros)
function makeBuildingUVGenerator(buildingHeight, tileWidthMeters) {
  return {
    generateTopUV(geometry, vertices, indexA, indexB, indexC) {
      const ax = vertices[indexA * 3];
      const ay = vertices[indexA * 3 + 1];
      const bx = vertices[indexB * 3];
      const by = vertices[indexB * 3 + 1];
      const cx = vertices[indexC * 3];
      const cy = vertices[indexC * 3 + 1];
      return [
        new THREE.Vector2(ax / 14, ay / 14),
        new THREE.Vector2(bx / 14, by / 14),
        new THREE.Vector2(cx / 14, cy / 14)
      ];
    },
    generateSideWallUV(geometry, vertices, indexA, indexB, indexC, indexD) {
      const ax = vertices[indexA * 3];
      const ay = vertices[indexA * 3 + 1];
      const az = vertices[indexA * 3 + 2];
      const bx = vertices[indexB * 3];
      const by = vertices[indexB * 3 + 1];
      const bz = vertices[indexB * 3 + 2];
      const cz = vertices[indexC * 3 + 2];
      const dz = vertices[indexD * 3 + 2];

      const wallLen = Math.hypot(bx - ax, by - ay);
      const uRepeat = Math.max(1, Math.round(wallLen / tileWidthMeters));
      const h = Math.max(1, buildingHeight);

      return [
        new THREE.Vector2(0, az / h),
        new THREE.Vector2(uRepeat, bz / h),
        new THREE.Vector2(uRepeat, cz / h),
        new THREE.Vector2(0, dz / h)
      ];
    }
  };
}

// Materiais da portaria (peças da entrada da Sede). Prédios do OSM usam mesh.userData.texturedMat.
function getBuildingBaseMaterial(facadeType, isNamed) {
  if (!texturesEnabled) return isNamed ? matNamed : matDefault;
  if (facadeType === 'portaria-left') return matPortariaLeftTextured;
  if (facadeType === 'portaria-right') return matPortariaRightTextured;
  if (facadeType === 'portaria-roof') return matPortariaRoofTextured;
  if (facadeType === 'portaria-guard') return matPortariaGuardTextured;
  return isNamed ? matNamed : matDefault;
}

// --- Projeção Lat/Lon -> Metros (X, Z) ---
function project(lon, lat, center) {
  const latRad = (center.lat * Math.PI) / 180;
  const x = (lon - center.lon) * 111320 * Math.cos(latRad);
  const z = -(lat - center.lat) * 110540;
  return [x, z];
}

function estimateHeight(props) {
  if (props.height) {
    const h = parseFloat(String(props.height).replace(',', '.'));
    if (!Number.isNaN(h) && h > 1) return h;
  }
  if (props['building:levels']) {
    const levels = parseFloat(props['building:levels']);
    if (!Number.isNaN(levels) && levels > 0) return levels * 3.6;
  }
  const name = (props.name || '').toLowerCase();
  if (name.includes('biblioteca') || name.includes('reitoria') || name.includes('central de aulas')) return 12;
  if (name.includes('ginásio') || name.includes('restaurante')) return 9;
  if (name.includes('bloco')) return 8.5;
  return 6.5;
}

function createPolygonShape(ring, center) {
  const shape = new THREE.Shape();
  ring.forEach(([lon, lat], idx) => {
    const [x, z] = project(lon, lat, center);
    // Shape usa (x, y); depois rotacionamos -90° em X, então y = -z
    if (idx === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  return shape;
}

function clearCampus() {
  scene.remove(campusGroup);
  campusGroup.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
  });
  campusGroup = new THREE.Group();
  scene.add(campusGroup);
  buildingMeshes = [];
  hoveredMesh = null;
  selectedMesh = null;
  hideInfoCard();
}

function addEntranceGateSede() {
  if (currentCampusKey !== 'sede') return;

  // Posição real da Portaria Principal da UFCG sobre o eixo da avenida de entrada
  const gateX = -58.1;
  const gateZ = 320.0;
  const gateGroup = new THREE.Group();
  gateGroup.position.set(gateX, 0, gateZ);

  const portariaMeta = {
    // No mapa oficial: símbolo "GUARITA" no acesso principal da Rua Aprígio Veloso
    name: 'GUARITA - ACESSO PRINCIPAL',
    props: {
      building: 'gatehouse',
      'addr:street': 'Rua Aprígio Veloso, 882'
    },
    official: [{ setor: null, numero: null, nome: 'GUARITA - ACESSO PRINCIPAL' }],
    height: 6.3,
    isNamed: true
  };

  function addGatePart(geo, x, y, z, facadeType) {
    const baseMat = getBuildingBaseMaterial(facadeType, true);
    const mesh = new THREE.Mesh(geo, baseMat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { ...portariaMeta, facadeType, baseMat };
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), matEdge));
    gateGroup.add(mesh);
    buildingMeshes.push(mesh);
    return mesh;
  }

  // 0. Largo de paralelepípedos na entrada da portaria (igual à foto Entrada.png)
  const plazaGeo = new THREE.PlaneGeometry(36, 26);
  // UV em metros, para usar o mesmo paralelepípedo dos estacionamentos
  const plazaUv = plazaGeo.attributes.uv;
  for (let i = 0; i < plazaUv.count; i++) plazaUv.setXY(i, plazaUv.getX(i) * 36, plazaUv.getY(i) * 26);
  const plaza = new THREE.Mesh(plazaGeo, matCobbleParking);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.14, 5);
  plaza.receiveShadow = true;
  gateGroup.add(plaza);

  // 1. Muro esquerdo branco com brasão UFCG (Entrada.png)
  addGatePart(new THREE.BoxGeometry(7.6, 5.2, 2.2), -11.2, 2.6, 0, 'portaria-left');

  // 2. Guarita central azul + faixa de vidro escuro (deixa dois vãos livres de 5m nas laterais)
  addGatePart(new THREE.BoxGeometry(4.8, 5.2, 3.0), 0, 2.6, 0, 'portaria-guard');
  const glassBand = new THREE.Mesh(new THREE.BoxGeometry(4.92, 1.65, 3.12), entradaGlassMat);
  glassBand.position.set(0, 3.1, 0);
  gateGroup.add(glassBand);

  // 3. Muro direito azul com placa "Universidade Federal de Campina Grande" (Entrada.png)
  addGatePart(new THREE.BoxGeometry(7.6, 5.2, 2.2), 11.2, 2.6, 0, 'portaria-right');

  // 4. Marquise branca superior unindo todo o pórtico
  addGatePart(new THREE.BoxGeometry(31.8, 1.15, 4.6), 0, 5.75, 0, 'portaria-roof');

  // 5. Canteiro com pinheiro na frente da guarita central (detalhe característico da Entrada.png)
  const planter = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 1.75, 0.55, 16),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 })
  );
  planter.position.set(0, 0.28, 2.5);
  planter.receiveShadow = true;
  gateGroup.add(planter);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.3, 2.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 })
  );
  trunk.position.set(0, 1.5, 2.5);
  trunk.castShadow = true;
  gateGroup.add(trunk);

  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
  const pine1 = new THREE.Mesh(new THREE.ConeGeometry(1.75, 3.4, 10), foliageMat);
  pine1.position.set(0, 3.6, 2.5);
  pine1.castShadow = true;
  const pine2 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.8, 10), foliageMat);
  pine2.position.set(0, 5.2, 2.5);
  pine2.castShadow = true;
  gateGroup.add(pine1, pine2);

  campusGroup.add(gateGroup);
}

// --- Grade de ferro no limite do campus (polígono amenity=university da UFCG no OSM) ---
const CAMPUS_BOUNDARY_ID = 'way/138277880';
const PORTARIA_POS = { x: -58.1, z: 320.0 }; // mesmo ponto de addEntranceGateSede
const FENCE = {
  height: 2.4,        // altura total (m)
  baseHeight: 0.4,    // mureta de concreto
  barSpacing: 0.3,    // distância entre as barras verticais
  postSpacing: 3.0,   // pilares mais grossos
  roadGap: 12,        // abertura onde uma rua cruza o limite
  footGap: 4,         // abertura onde uma calçada/caminho cruza o limite
  portariaGap: 17     // raio livre ao redor da portaria principal
};
const FOOT_HIGHWAYS = ['footway', 'path', 'steps', 'pedestrian', 'cycleway'];
const fenceIronMat = new THREE.MeshStandardMaterial({ color: 0x2b3137, roughness: 0.5, metalness: 0.65 });
const fenceBaseMat = new THREE.MeshStandardMaterial({ color: 0xd4d4cf, roughness: 0.9 });

// Interseção entre os segmentos p1-p2 e p3-p4; retorna a fração ao longo de p1-p2 ou null
function segmentIntersectionT(p1, p2, p3, p4) {
  const d1x = p2.x - p1.x, d1z = p2.z - p1.z;
  const d2x = p4.x - p3.x, d2z = p4.z - p3.z;
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p3.x - p1.x) * d2z - (p3.z - p1.z) * d2x) / den;
  const u = ((p3.x - p1.x) * d1z - (p3.z - p1.z) * d1x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

function addCampusFence(geojson, center) {
  const boundary = geojson.features.find((f) => f.id === CAMPUS_BOUNDARY_ID);
  if (!boundary || boundary.geometry?.type !== 'Polygon') return;

  const ring = boundary.geometry.coordinates[0].map(([lon, lat]) => {
    const [x, z] = project(lon, lat, center);
    return { x, z };
  });

  // Segmentos do perímetro com a posição acumulada (s) ao longo dele
  const segs = [];
  let perimeter = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-3) continue;
    segs.push({ a, b, len, s0: perimeter });
    perimeter += len;
  }

  // Aberturas onde ruas e caminhos cruzam o limite do campus
  const gaps = [];
  for (const f of geojson.features) {
    const hw = f.properties?.highway;
    if (!hw || f.geometry?.type !== 'LineString') continue;
    const half = (FOOT_HIGHWAYS.includes(hw) ? FENCE.footGap : FENCE.roadGap) / 2;
    const pts = f.geometry.coordinates.map(([lon, lat]) => {
      const [x, z] = project(lon, lat, center);
      return { x, z };
    });
    for (let j = 0; j < pts.length - 1; j++) {
      for (const seg of segs) {
        const t = segmentIntersectionT(seg.a, seg.b, pts[j], pts[j + 1]);
        if (t !== null) gaps.push({ s: seg.s0 + t * seg.len, half });
      }
    }
  }
  const isOpen = (s, x, z) => {
    if (Math.hypot(x - PORTARIA_POS.x, z - PORTARIA_POS.z) < FENCE.portariaGap) return true;
    return gaps.some((g) => {
      const d = Math.abs(s - g.s);
      return Math.min(d, perimeter - d) < g.half;
    });
  };

  // Percorre o perímetro: barras, pilares e trechos contínuos (para mureta e travessas)
  const bars = [];
  const posts = [];
  const runs = [];
  let nextPostS = 0;
  for (const seg of segs) {
    const dx = (seg.b.x - seg.a.x) / seg.len;
    const dz = (seg.b.z - seg.a.z) / seg.len;
    const yaw = Math.atan2(-dz, dx);
    let runStart = null;
    const steps = Math.max(1, Math.round(seg.len / FENCE.barSpacing));
    for (let k = 0; k <= steps; k++) {
      const local = (k / steps) * seg.len;
      const s = seg.s0 + local;
      const x = seg.a.x + dx * local;
      const z = seg.a.z + dz * local;
      const open = isOpen(s, x, z);
      if (!open) {
        if (k < steps) bars.push({ x, z, yaw });
        if (s >= nextPostS) {
          posts.push({ x, z, yaw });
          nextPostS = s + FENCE.postSpacing;
        }
        if (runStart === null) runStart = local;
      }
      if ((open || k === steps) && runStart !== null) {
        const end = open ? local - seg.len / steps : local;
        if (end - runStart > 0.2) {
          if (open) posts.push({ x: seg.a.x + dx * end, z: seg.a.z + dz * end, yaw }); // pilar no fim do trecho
          runs.push({ x: seg.a.x + dx * (runStart + end) / 2, z: seg.a.z + dz * (runStart + end) / 2, len: end - runStart, yaw });
        }
        runStart = null;
      }
    }
  }

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  function addInstanced(items, mat, place) {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(unitBox, mat, items.length);
    items.forEach((it, i) => {
      place(it);
      q.setFromAxisAngle(yAxis, it.yaw);
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    campusGroup.add(mesh);
  }

  const barH = FENCE.height - FENCE.baseHeight;
  const railLevels = [FENCE.baseHeight + 0.15, FENCE.height - 0.12];
  addInstanced(runs, fenceBaseMat, (r) => {
    p.set(r.x, FENCE.baseHeight / 2, r.z);
    sc.set(r.len, FENCE.baseHeight, 0.22);
  });
  addInstanced(bars, fenceIronMat, (b) => {
    p.set(b.x, FENCE.baseHeight + barH / 2, b.z);
    sc.set(0.035, barH, 0.035);
  });
  addInstanced(posts, fenceIronMat, (b) => {
    p.set(b.x, (FENCE.height + 0.1) / 2, b.z);
    sc.set(0.1, FENCE.height + 0.1, 0.1);
  });
  const rails = runs.flatMap((r) => railLevels.map((y) => ({ ...r, y })));
  addInstanced(rails, fenceIronMat, (r) => {
    p.set(r.x, r.y, r.z);
    sc.set(r.len, 0.06, 0.05);
  });
}

// --- Utilidades geométricas no plano XZ ---
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distToSegment(px, pz, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}

function ringBBox(ring) {
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of ring) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.z < b.minZ) b.minZ = p.z;
    if (p.z > b.maxZ) b.maxZ = p.z;
  }
  return b;
}

// Grade espacial de segmentos (consulta "existe segmento a menos de r deste ponto?")
class SegmentGrid {
  constructor(cell = 25) {
    this.cell = cell;
    this.map = new Map();
  }
  key(cx, cz) { return `${cx},${cz}`; }
  add(a, b, radius, owner = null) {
    const seg = { a, b, radius, owner };
    const c = this.cell;
    const x0 = Math.floor((Math.min(a.x, b.x) - radius) / c);
    const x1 = Math.floor((Math.max(a.x, b.x) + radius) / c);
    const z0 = Math.floor((Math.min(a.z, b.z) - radius) / c);
    const z1 = Math.floor((Math.max(a.z, b.z) + radius) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz);
        if (!this.map.has(k)) this.map.set(k, []);
        this.map.get(k).push(seg);
      }
    }
  }
  /** true se algum segmento (de outro dono) estiver a menos de radius + extra do ponto */
  hits(x, z, extra = 0, ignoreOwner = null) {
    const list = this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!list) return false;
    for (const seg of list) {
      if (ignoreOwner !== null && seg.owner === ignoreOwner) continue;
      if (distToSegment(x, z, seg.a, seg.b) < seg.radius + extra) return true;
    }
    return false;
  }
}

// --- Vegetação (árvores instanciadas; posições determinísticas a cada carga) ---
function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const treeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5442, roughness: 0.95 });
const treeCrownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1, 6).translate(0, 0.5, 0);
const crownRoundGeo = new THREE.IcosahedronGeometry(1, 1);
const crownFlatGeo = new THREE.SphereGeometry(1, 9, 6);
const bushGeo = new THREE.IcosahedronGeometry(1, 0);

/**
 * ctx: { campusRing, buildingGrid, roadGrid, fenceGrid, buildingRings, blockRings,
 *        woodRings, scrubRings, parkRings, campusRoads, treeNodes }
 */
function addVegetation(ctx) {
  const rand = mulberry32(20261218);
  const trees = [];   // { x, z, s, kind: 'round' | 'flat' }
  const bushes = [];  // { x, z, s }

  const blocked = (x, z, clearance = 2.5) => {
    if (ctx.roadGrid.hits(x, z, 1.2)) return true;
    if (ctx.buildingGrid.hits(x, z, clearance)) return true;
    if (ctx.fenceGrid.hits(x, z, 1.5)) return true;
    if (Math.hypot(x - PORTARIA_POS.x, z - PORTARIA_POS.z) < 22) return true;
    for (const r of ctx.buildingRings) if (pointInRing(x, z, r)) return true;
    for (const r of ctx.blockRings) if (pointInRing(x, z, r)) return true;
    return false;
  };
  const kindFor = () => (rand() < 0.45 ? 'flat' : 'round'); // 'flat' lembra algaroba/caatinga
  const addTree = (x, z, sMin = 0.75, sMax = 1.3) => trees.push({ x, z, s: sMin + rand() * (sMax - sMin), kind: kindFor() });

  // Espalha pontos com jitter numa grade dentro de um anel
  function scatter(ring, spacing, prob, fn) {
    const bb = ringBBox(ring);
    for (let x = bb.minX; x <= bb.maxX; x += spacing) {
      for (let z = bb.minZ; z <= bb.maxZ; z += spacing) {
        if (rand() > prob) continue;
        const px = x + (rand() - 0.5) * spacing * 0.9;
        const pz = z + (rand() - 0.5) * spacing * 0.9;
        if (pointInRing(px, pz, ring)) fn(px, pz);
      }
    }
  }

  // 1. Bosques: mata densa
  for (const ring of ctx.woodRings) scatter(ring, 6, 0.9, (x, z) => { if (!blocked(x, z, 1.5)) addTree(x, z, 0.85, 1.45); });
  // 2. Vegetação rasteira: arbustos
  for (const ring of ctx.scrubRings) scatter(ring, 4, 0.7, (x, z) => { if (!blocked(x, z, 1)) bushes.push({ x, z, s: 0.7 + rand() * 0.8 }); });
  // 3. Praças e jardins: árvores esparsas
  for (const ring of ctx.parkRings) scatter(ring, 11, 0.6, (x, z) => { if (!blocked(x, z)) addTree(x, z); });
  // 4. Arborização ao longo das ruas internas do campus
  for (const road of ctx.campusRoads) {
    const { pts, halfW } = road;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      for (let t = 6; t < len - 3; t += 13) {
        for (const side of [1, -1]) {
          if (rand() > 0.7) continue;
          const off = (halfW + 3.5 + rand() * 1.5) * side;
          const x = a.x + ux * t - uz * off;
          const z = a.z + uz * t + ux * off;
          if (pointInRing(x, z, ctx.campusRing) && !blocked(x, z)) addTree(x, z);
        }
      }
    }
  }
  // 5. Árvores soltas pelo terreno do campus
  scatter(ctx.campusRing, 19, 0.38, (x, z) => {
    for (const r of ctx.woodRings) if (pointInRing(x, z, r)) return;
    if (!blocked(x, z, 3)) addTree(x, z);
  });
  // 6. Árvores mapeadas individualmente no OSM
  for (const t of ctx.treeNodes) addTree(t.x, t.z, 1.0, 1.3);
  // 7. Moitas ao pé das árvores, para quebrar a regularidade
  for (const t of trees) {
    if (rand() < 0.18) {
      const ang = rand() * Math.PI * 2;
      const x = t.x + Math.cos(ang) * 2.2;
      const z = t.z + Math.sin(ang) * 2.2;
      if (!blocked(x, z, 1)) bushes.push({ x, z, s: 0.5 + rand() * 0.5 });
    }
  }

  // --- Malhas instanciadas ---
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  const leafColor = () => color.setHSL(0.21 + rand() * 0.08, 0.38 + rand() * 0.2, 0.15 + rand() * 0.09);

  function instanced(geo, mat, count) {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    campusGroup.add(mesh);
    return mesh;
  }

  const round = trees.filter((t) => t.kind === 'round');
  const flat = trees.filter((t) => t.kind === 'flat');
  const trunks = instanced(trunkGeo, treeTrunkMat, trees.length);
  const crownsRound = instanced(crownRoundGeo, treeCrownMat, Math.max(1, round.length));
  const crownsFlat = instanced(crownFlatGeo, treeCrownMat, Math.max(1, flat.length));
  crownsRound.count = round.length;
  crownsFlat.count = flat.length;

  let ti = 0;
  let ri = 0;
  let fi = 0;
  for (const t of trees) {
    const s = t.s;
    const trunkH = (t.kind === 'flat' ? 2.0 : 2.6) * s;
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    pos.set(t.x, 0, t.z);
    scl.set(s, trunkH, s);
    m.compose(pos, q, scl);
    trunks.setMatrixAt(ti++, m);

    if (t.kind === 'round') {
      pos.set(t.x, trunkH + 1.9 * s, t.z);
      scl.set(2.6 * s, 2.3 * s, 2.6 * s);
      m.compose(pos, q, scl);
      crownsRound.setMatrixAt(ri, m);
      crownsRound.setColorAt(ri++, leafColor());
    } else {
      pos.set(t.x, trunkH + 0.8 * s, t.z);
      scl.set(3.6 * s, 1.25 * s, 3.4 * s);
      m.compose(pos, q, scl);
      crownsFlat.setMatrixAt(fi, m);
      crownsFlat.setColorAt(fi++, leafColor());
    }
  }

  if (bushes.length) {
    const bushMesh = instanced(bushGeo, treeCrownMat, bushes.length);
    bushes.forEach((b, i) => {
      q.setFromAxisAngle(up, rand() * Math.PI * 2);
      pos.set(b.x, 0.5 * b.s, b.z);
      scl.set(1.3 * b.s, 0.9 * b.s, 1.2 * b.s);
      m.compose(pos, q, scl);
      bushMesh.setMatrixAt(i, m);
      bushMesh.setColorAt(i, leafColor());
    });
  }
  return { trees: trees.length, bushes: bushes.length };
}

async function loadCampus(campusKey) {
  currentCampusKey = campusKey;
  const cfg = CAMPUSES[campusKey];
  document.getElementById('stats').textContent = `Carregando ${cfg.label}...`;
  clearCampus();

  try {
    const res = await fetch(cfg.file);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const geojson = await res.json();
    if (campusKey === 'sede' && extraFeatures.length) geojson.features.push(...extraFeatures);

    let buildingCount = 0;
    let roadCount = 0;
    const toXZ = ([lon, lat]) => {
      const [x, z] = project(lon, lat, cfg.center);
      return { x, z };
    };
    // Dados coletados na 1ª passada para recortes de meio-fio e vegetação
    const veg = {
      campusRing: null,
      buildingGrid: new SegmentGrid(25),
      roadGrid: new SegmentGrid(25),
      fenceGrid: new SegmentGrid(25),
      buildingRings: [],
      blockRings: [],
      woodRings: [],
      scrubRings: [],
      parkRings: [],
      campusRoads: [],
      treeNodes: []
    };
    const roadDefs = [];

    // Foco no campus: só entram prédios dentro do limite da UFCG; vias e áreas só no campus
    // ou numa faixa de contexto ao redor dele.
    const campusFeature = geojson.features.find((f) => f.id === CAMPUS_BOUNDARY_ID);
    const campusRingXZ = campusFeature ? campusFeature.geometry.coordinates[0].map(toXZ) : null;
    const boundaryGrid = new SegmentGrid(40);
    if (campusRingXZ) {
      for (let k = 0; k < campusRingXZ.length - 1; k++) boundaryGrid.add(campusRingXZ[k], campusRingXZ[k + 1], CONTEXT_BUFFER);
    }
    const inCampus = (x, z) => !campusRingXZ || pointInRing(x, z, campusRingXZ);
    // buf <= CONTEXT_BUFFER (a grade foi montada com esse raio)
    const nearCampus = (x, z, buf = CONTEXT_BUFFER) => inCampus(x, z) || boundaryGrid.hits(x, z, buf - CONTEXT_BUFFER);
    const ringCenter = (r) => ({ x: r.reduce((a, p) => a + p.x, 0) / r.length, z: r.reduce((a, p) => a + p.z, 0) / r.length });

    // Divide uma via em trechos que ficam dentro da faixa de contexto
    const clipRoad = (pts) => {
      const dense = [];
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k];
        const b = pts[k + 1];
        const n = Math.max(1, Math.ceil(a.distanceTo(b) / 8));
        for (let t = 0; t < n; t++) dense.push(a.clone().lerp(b, t / n));
      }
      dense.push(pts[pts.length - 1].clone());
      const runs = [];
      let cur = [];
      for (const p of dense) {
        if (nearCampus(p.x, p.z, ROAD_CONTEXT)) cur.push(p);
        else {
          if (cur.length >= 2) runs.push(cur);
          cur = [];
        }
      }
      if (cur.length >= 2) runs.push(cur);
      return runs;
    };

    for (const feature of geojson.features) {
      const props = feature.properties || {};
      const geom = feature.geometry;
      if (!geom) continue;

      // 1. Prédios (ExtrudeGeometry com fachadas reais da UFCG)
      if (props.building && geom.type === 'Polygon') {
        const ring = geom.coordinates[0];
        if (!ring || ring.length < 4) continue;
        if (removedBuildings.has(feature.id)) continue; // não existe no campus (ajustes_manuais.json)

        const bc = ringCenter(ring.map(toXZ));
        if (!inCampus(bc.x, bc.z)) continue; // prédios fora da UFCG não entram

        const shape = createPolygonShape(ring, cfg.center);
        const facadeEntry = USE_FACADE_TEXTURES ? findFacadeEntry(feature) : null;
        const height = heightOverrides[feature.id] > 0
          ? heightOverrides[feature.id]
          : facadeEntry && facadeEntry.altura > 0 ? facadeEntry.altura : estimateHeight(props);
        const official = officialNames[feature.id] || null;
        const isNamed = Boolean(official);
        const levels = parseFloat(props['building:levels']);
        const floors = levels > 0 ? Math.round(levels) : Math.max(1, Math.round(height / FLOOR_HEIGHT));

        const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
          depth: height,
          bevelEnabled: false,
          UVGenerator: makeBuildingUVGenerator(height, NEUTRAL_MODULE_WIDTH)
        });
        // Paredes: UVs e materiais por orientação, conforme predios.json (antes da rotação)
        const texturedMat = USE_FACADE_TEXTURES
          ? applyFacadeLayout(extrudeGeo, height, facadeEntry, floors)
          : plainBuildingMat;
        extrudeGeo.rotateX(-Math.PI / 2);

        const baseMat = texturedMat;
        const mesh = new THREE.Mesh(extrudeGeo, baseMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = {
          props,
          height,
          isNamed,
          facadeType: USE_FACADE_TEXTURES ? (facadeEntry ? 'foto' : 'neutro') : 'liso',
          facadeCredits: USE_FACADE_TEXTURES ? getFacadeCredits(facadeEntry) : [],
          texturedMat,
          baseMat,
          official,
          manualName: manualNamedIds.has(feature.id),
          name: official ? officialDisplayName(official) : 'Edificação sem identificação no mapa oficial'
        };

        // Contorno suave
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeo, 25), matEdge);
        mesh.add(edges);

        campusGroup.add(mesh);
        buildingMeshes.push(mesh);

        const bRing = ring.map(toXZ);
        veg.buildingRings.push(bRing);
        for (let k = 0; k < bRing.length - 1; k++) veg.buildingGrid.add(bRing[k], bRing[k + 1], 0);

        buildingCount++;
        continue;
      }

      // 2. Áreas no solo (campus, áreas verdes, estacionamentos, quadras)
      if (geom.type === 'Polygon') {
        const ring = geom.coordinates[0];
        if (!ring || ring.length < 4) continue;

        const xzRing = ring.map(toXZ);
        // Outros terrenos universitários (ex.: UEPB) e áreas longe do campus não entram
        if (props.amenity === 'university' && feature.id !== CAMPUS_BOUNDARY_ID) continue;
        const ac = ringCenter(xzRing);
        if (feature.id !== CAMPUS_BOUNDARY_ID && !nearCampus(ac.x, ac.z, AREA_CONTEXT)) continue;
        if (feature.id === CAMPUS_BOUNDARY_ID) {
          veg.campusRing = xzRing;
          for (let k = 0; k < xzRing.length - 1; k++) veg.fenceGrid.add(xzRing[k], xzRing[k + 1], 0);
        }
        if (props.natural === 'water' || props.water || props.amenity === 'parking' || props.leisure === 'pitch' ||
            props.leisure === 'track' || props.sport || props['area:highway']) veg.blockRings.push(xzRing);
        else if (props.natural === 'wood') veg.woodRings.push(xzRing);
        else if (props.natural === 'scrub') veg.scrubRings.push(xzRing);
        else if (['park', 'garden'].includes(props.leisure) || props.landuse === 'grass') veg.parkRings.push(xzRing);

        const area = pickAreaMaterial(props);
        if (area) {
          const shape = createPolygonShape(ring, cfg.center);
          const geo = new THREE.ShapeGeometry(shape); // UV em metros
          geo.rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(geo, area.mat);
          mesh.position.y = area.y;
          mesh.receiveShadow = true;
          campusGroup.add(mesh);
        }
        continue;
      }

      // 3. Vias: só coleta aqui; o desenho vem depois (o meio-fio precisa conhecer todas as vias)
      if (props.highway && geom.type === 'LineString') {
        const pts = geom.coordinates.map(([lon, lat]) => {
          const [x, z] = project(lon, lat, cfg.center);
          return new THREE.Vector3(x, 0, z);
        });
        if (pts.length >= 2) {
          for (const run of clipRoad(pts)) roadDefs.push({ id: roadDefs.length, props, pts: run });
        }
      }
      if (props.natural === 'tree' && geom.type === 'Point') veg.treeNodes.push(toXZ(geom.coordinates));
    }

    // Largura e tipo de cada via
    for (const road of roadDefs) {
      const hw = road.props.highway;
      road.isFoot = ['footway', 'path', 'steps', 'pedestrian'].includes(hw);
      road.isMainAsphalt = ['primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link'].includes(hw);
      road.isCampusCobble = ['service', 'living_street', 'unclassified'].includes(hw);
      road.width = road.isFoot ? 2.6 : road.isMainAsphalt ? (hw.startsWith('primary') ? 11.0 : 8.5) : road.isCampusCobble ? 7.2 : 7.6;
      // Corredores de estacionamento e acessos não têm o meio-fio amarelo
      road.hasCurb = road.isCampusCobble && !['parking_aisle', 'driveway'].includes(road.props.service);
      if (!['bus_stop', 'give_way', 'stop'].includes(hw)) {
        for (let k = 0; k < road.pts.length - 1; k++) veg.roadGrid.add(road.pts[k], road.pts[k + 1], road.width / 2, road.id);
      }
      if (road.isCampusCobble && road.hasCurb) veg.campusRoads.push({ pts: road.pts, halfW: road.width / 2 });
    }

    // 3. Vias em 3D: paralelepípedos da universidade, calçadas e avenidas externas
    for (const road of roadDefs) {
      const { pts, width } = road;
      const curbKeep = (x, z) =>
        !veg.roadGrid.hits(x, z, -0.2, road.id) && Math.hypot(x - PORTARIA_POS.x, z - PORTARIA_POS.z) > 19;
      if (road.isFoot) {
        addRoadRibbon(pts, width, 0.11, matSidewalk, SIDEWALK_TILE, false, false);
      } else if (road.isMainAsphalt) {
        addRoadRibbon(pts, width, 0.16, matAsphaltRoad, ASPHALT_TILE, false, false);
        addRoadRibbon(pts, width, 0.165, matRoadMarkings, 9.0, false, true, false); // faixas pintadas
      } else if (road.isCampusCobble) {
        // Ruas internas da UFCG: paralelepípedos com meio-fio amarelo característico
        addRoadRibbon(pts, width, 0.15, matCobbleRoad, COBBLE_TILE, road.hasCurb, false, true, curbKeep);
      } else {
        // Ruas residenciais do entorno (paralelepípedo sem meio-fio amarelo)
        addRoadRibbon(pts, width, 0.14, matCobbleRoad, COBBLE_TILE, false, false);
      }
      roadCount++;
    }

    if (veg.campusRing) addVegetation(veg);
    addEntranceGateSede();
    addCampusFence(geojson, cfg.center);

    document.getElementById('stats').textContent =
      `${cfg.label} · ${buildingCount} prédios · ${roadCount} vias`;
    if (campusRingXZ) fitViewToCampus(campusRingXZ);
    setOverviewCamera();
  } catch (err) {
    console.error(err);
    document.getElementById('stats').textContent =
      'Erro ao carregar GeoJSON. Abra via servidor HTTP local (ex: python -m http.server).';
  }
}

// --- Enquadramento no campus ---
const CONTEXT_BUFFER = 60; // m ao redor do limite da UFCG (raio máximo de contexto)
const ROAD_CONTEXT = 45;   // vias de fora: só até esta distância do limite
const AREA_CONTEXT = 20;   // áreas de fora (estacionamentos, praças): só coladas no limite
const campusView = { cx: 0, cz: 0, r: 450, minX: -500, maxX: 500, minZ: -500, maxZ: 500 };

function fitViewToCampus(ring) {
  const bb = ringBBox(ring);
  Object.assign(campusView, {
    cx: (bb.minX + bb.maxX) / 2,
    cz: (bb.minZ + bb.maxZ) / 2,
    r: Math.max(bb.maxX - bb.minX, bb.maxZ - bb.minZ) / 2,
    minX: bb.minX, maxX: bb.maxX, minZ: bb.minZ, maxZ: bb.maxZ
  });
  controls.maxDistance = campusView.r * 2.4;
  // Sol e sombras centrados no campus
  dirLight.target.position.set(campusView.cx, 0, campusView.cz);
  scene.add(dirLight.target);
  dirLight.position.copy(sunDir).multiplyScalar(900).add(dirLight.target.position);
  const sd = campusView.r + 90;
  Object.assign(dirLight.shadow.camera, { left: -sd, right: sd, top: sd, bottom: -sd });
  dirLight.shadow.camera.updateProjectionMatrix();
}

function overviewPose() {
  const { cx, cz, r } = campusView;
  return {
    pos: new THREE.Vector3(cx + r * 0.05, r * 1.35, cz + r * 1.55),
    target: new THREE.Vector3(cx, 0, cz)
  };
}

// Não deixa o centro da câmera sair do campus ao arrastar
controls.addEventListener('change', () => {
  const t = controls.target;
  const m = 60;
  t.x = THREE.MathUtils.clamp(t.x, campusView.minX - m, campusView.maxX + m);
  t.z = THREE.MathUtils.clamp(t.z, campusView.minZ - m, campusView.maxZ + m);
  t.y = THREE.MathUtils.clamp(t.y, 0, 40);
});

function resetCamera() {
  const { pos, target } = overviewPose();
  animateCameraTo(pos, target);
}

// Visão geral do campus, sem animação (usada ao carregar)
function setOverviewCamera() {
  cameraTargetAnim = null;
  const { pos, target } = overviewPose();
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
}

function animateCameraTo(pos, target) {
  cameraTargetAnim = { pos, target, progress: 0 };
}

function focusOnBuilding(mesh) {
  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const dist = Math.max(55, size * 2.2);
  const newPos = new THREE.Vector3(center.x + dist * 0.65, center.y + dist * 0.85, center.z + dist * 0.85);
  animateCameraTo(newPos, center);
  selectBuilding(mesh);
}

// --- Seleção e Tooltip ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const tooltip = document.getElementById('tooltip');
const infoCard = document.getElementById('info-card');
const infoTitle = document.getElementById('info-title');
const infoMeta = document.getElementById('info-meta');

function selectBuilding(mesh) {
  if (selectedMesh && selectedMesh !== mesh) {
    selectedMesh.material = selectedMesh.userData.baseMat;
  }
  selectedMesh = mesh;
  if (!mesh) {
    hideInfoCard();
    return;
  }
  mesh.material = matSelected;
  const { name, props, height } = mesh.userData;
  infoTitle.textContent = name;

  const lines = [];
  const official = mesh.userData.official;
  if (official) {
    const refs = official.filter((e) => e.setor).map((e) => `${SECTOR_LABEL[e.setor] || e.setor} · nº ${String(e.numero).padStart(2, '0')}`);
    if (refs.length) lines.push(`Mapa oficial: ${[...new Set(refs)].join(', ')}`);
  }
  if (props.building && props.building !== 'yes') lines.push(`Tipo: ${props.building}`);
  if (props['building:levels']) lines.push(`Pavimentos: ${props['building:levels']}`);
  lines.push(`Altura 3D: ~${height.toFixed(1)} m`);
  if (props.amenity) lines.push(`Uso: ${props.amenity}`);
  if (props['addr:street']) lines.push(`Endereço: ${props['addr:street']}`);
  const credits = mesh.userData.facadeCredits || [];
  if (credits.length) lines.push(`Fachada: foto de ${credits.join(', ')} — Wikimedia Commons`);
  else if (mesh.userData.facadeType === 'neutro') lines.push('Fachada: genérica (sem foto verificada)');
  if (official && !mesh.userData.manualName) lines.push('Fonte do nome: mapa oficial da UFCG (Prefeitura Universitária)');
  else if (official) lines.push('Fonte do nome: Prefeitura Universitária (ajuste manual)');
  infoMeta.textContent = lines.join('\n');
  renderObrasInCard(mesh);
  if (isMobileLayout()) {
    setObrasPanelOpen(false);
    infoCard.classList.remove('expanded');
  }
  infoCard.classList.remove('hidden');
  syncMobileSheetClasses();
}

function hideInfoCard() {
  infoCard.classList.add('hidden');
  infoCard.classList.remove('expanded');
  if (selectedMesh) {
    selectedMesh.material = selectedMesh.userData.baseMat;
    selectedMesh = null;
  }
  syncMobileSheetClasses();
}


// =====================================================================
// --- Obras nos blocos (lidas da planilha dados/obras.xlsx) ---
// =====================================================================
// Em Docker / server.py, a URL e a aba vêm de /api/config.json (alimentado pelo .env).
// Se servido de forma puramente estática, faz fallback para o arquivo local dados/obras.xlsx.
const OBRAS_CONFIG_URL = './api/config.json';
let obrasJsonUrl = null;
let obrasUrl = './dados/obras.xlsx';
let obrasSheetName = 'Obras';
let obrasSourceLabel = 'dados/obras.xlsx';
const STATUS_INFO = {
  'Paralisada': { color: '#ef4444', prio: 4 },
  'Em andamento': { color: '#f59e0b', prio: 3 },
  'Planejada': { color: '#3b82f6', prio: 2 },
  'Concluída': { color: '#22c55e', prio: 1 }
};
const STATUS_ORDER = ['Em andamento', 'Paralisada', 'Planejada', 'Concluída'];
let obras = [];
let obrasNaoLocalizadas = [];
let obrasLoadError = null;
let obrasStatusFilter = null;
const obraMarkers = [];
const statusMaterialCache = new Map();

const stripAccents = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function normalizeStatus(v) {
  const t = stripAccents(String(v ?? '').trim().toLowerCase());
  return Object.keys(STATUS_INFO).find((k) => stripAccents(k.toLowerCase()) === t) || (t ? String(v).trim() : 'Planejada');
}
function statusColor(st) { return (STATUS_INFO[st] || { color: '#64748b' }).color; }

// Datas: número serial do Excel, Date ou texto dd/mm/aaaa -> Date em UTC
function parseSheetDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000));
  const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return new Date(Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]));
  return null;
}
const formatDate = (d) => (d ? d.toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—');

function parsePercent(v) {
  if (v === null || v === undefined || v === '') return 0;
  let n = typeof v === 'number' ? v : parseFloat(String(v).replace('%', '').replace(',', '.'));
  if (Number.isNaN(n)) return 0;
  if (typeof v === 'number' ? n <= 1 : !String(v).includes('%') && n <= 1) n *= 100;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function parseMoney(v) {
  if (typeof v === 'number') return v;
  if (!v) return null;
  const n = parseFloat(String(v).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  return Number.isNaN(n) ? null : n;
}

function normalizePhotoUrl(raw) {
  const s = String(raw ?? '').trim();
  // Ignora vazio ou placeholders de erro do Excel/Sheets em células com imagem Rich Data (#VALUE!, #N/A...)
  if (!s || /^#[A-Z0-9/!?]+$/i.test(s)) return null;

  // 1. Mídia raster extraída pelo servidor
  if (/^\.\/api\/obras-media\/[0-9a-f]{16}\.(?:png|jpg|gif|webp)$/.test(s)) {
    return s;
  }

  // 2. Fotos locais em dados/fotos/ (sem path traversal)
  const cleanRel = s.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleanRel.includes('..') && cleanRel.startsWith('dados/fotos/')) {
    return `./${cleanRel}`;
  }

  // 3. Apenas URLs HTTPS válidas (bloqueia javascript:, data:, http:, etc.)
  if (/^https:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== 'https:' || !u.hostname) return null;
      const driveFile = s.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i)
        || s.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([^&#]+)/i);
      if (driveFile) return `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFile[1])}&sz=w1600`;
      return u.href;
    } catch {
      return null;
    }
  }

  return null;
}

function collectRowPhotos(r) {
  const out = [];
  const seen = new Set();
  const push = (u) => {
    const clean = normalizePhotoUrl(u);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  for (const key of Object.keys(r)) {
    if (!/^fotos?(?:\s*\d+)?$/i.test(key.trim())) continue;
    const val = r[key];
    if (val === null || val === undefined || val === '') continue;
    if (Array.isArray(val)) {
      for (const item of val) push(item);
    } else {
      for (const part of String(val).split(/[;\r\n]+/)) push(part);
    }
  }
  return out;
}

function rowToObra(r) {
  const get = (k) => (r[k] === null || r[k] === undefined || r[k] === '' ? null : r[k]);
  const setor = String(get('Setor') ?? '').trim().toUpperCase();
  const numero = parseInt(get('Nº no mapa'), 10);
  const id = String(get('ID') ?? '').trim();
  const servico = String(get('Serviço') ?? '').trim();
  if (!id && !servico) return null; // linha vazia
  return {
    id,
    setor,
    numero,
    ref: setor && numero ? `${setor}${String(numero).padStart(2, '0')}` : '',
    servico: servico || '(serviço sem título)',
    tipo: String(get('Tipo') ?? '').trim(),
    status: normalizeStatus(get('Status')),
    pct: parsePercent(get('% concluído')),
    inicio: parseSheetDate(get('Início')),
    previsao: parseSheetDate(get('Previsão de término')),
    conclusao: parseSheetDate(get('Conclusão')),
    responsavel: String(get('Responsável (fiscal)') ?? '').trim(),
    empresa: String(get('Empresa') ?? '').trim(),
    contrato: String(get('Contrato/Processo') ?? '').trim(),
    valor: parseMoney(get('Valor (R$)')),
    descricao: String(get('Descrição') ?? '').trim(),
    fotos: collectRowPhotos(r),
    atualizacao: parseSheetDate(get('Última atualização')),
    observacoes: String(get('Observações') ?? '').trim(),
    meshes: []
  };
}

async function loadObras() {
  try {
    try {
      const cfgRes = await fetch(OBRAS_CONFIG_URL, { cache: 'no-store' });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        if (cfg.obrasJsonUrl) obrasJsonUrl = cfg.obrasJsonUrl;
        if (cfg.obrasUrl) obrasUrl = cfg.obrasUrl;
        if (cfg.sheetName) obrasSheetName = cfg.sheetName;
        if (cfg.source) obrasSourceLabel = cfg.source;
      }
    } catch {
      // Sem backend de configuração: segue com ./dados/obras.xlsx
    }

    // Modo Docker / server.py: lê apenas JSON filtrado (nunca expõe o .xlsx bruto ao navegador)
    if (obrasJsonUrl) {
      const res = await fetch(obrasJsonUrl, { cache: 'no-store' });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.error) detail = errJson.error;
        } catch {}
        throw new Error(detail);
      }
      const payload = await res.json();
      obras = (Array.isArray(payload?.rows) ? payload.rows : []).map(rowToObra).filter(Boolean);
      obrasLoadError = null;
      return;
    }

    // Fallback estático fora do Docker: lê ./dados/obras.xlsx via SheetJS
    const res = await fetch(obrasUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const wb = XLSX.read(await res.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[obrasSheetName] || wb.Sheets[wb.SheetNames[0]];
    obras = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true }).map(rowToObra).filter(Boolean);
    obrasLoadError = null;
  } catch (err) {
    console.error('Não foi possível ler a planilha de obras:', err);
    obras = [];
    obrasLoadError = err;
  }
}

function dominantStatus(list) {
  return list.reduce((best, o) => ((STATUS_INFO[o.status]?.prio || 0) > (STATUS_INFO[best]?.prio || 0) ? o.status : best), list[0].status);
}

// Paredes do bloco tingidas com a cor do status (telhado continua igual)
function statusMaterial(status) {
  if (!statusMaterialCache.has(status)) {
    const wall = new THREE.Color(0xeeebe4).lerp(new THREE.Color(statusColor(status)), 0.5);
    statusMaterialCache.set(status, [matRoofPlain, new THREE.MeshStandardMaterial({ color: wall, roughness: 0.8 })]);
  }
  return statusMaterialCache.get(status);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Etiqueta flutuante: serviço, status e % (ou "N obras")
function createObraLabelTexture(list, status) {
  const W = 640;
  const H = 168;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const color = statusColor(status);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 14;
  roundRect(ctx, 10, 10, W - 20, H - 36, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.fill();
  ctx.shadowBlur = 0;
  // ponteiro
  ctx.beginPath();
  ctx.moveTo(W / 2 - 16, H - 27);
  ctx.lineTo(W / 2, H - 6);
  ctx.lineTo(W / 2 + 16, H - 27);
  ctx.fill();
  // faixa de cor do status
  roundRect(ctx, 10, 10, 22, H - 36, 11);
  ctx.fillStyle = color;
  ctx.fill();

  const main = list.length === 1 ? list[0] : list.slice().sort((a, b) => (STATUS_INFO[b.status]?.prio || 0) - (STATUS_INFO[a.status]?.prio || 0))[0];
  let title = list.length === 1 ? main.servico : `${list.length} obras · ${main.servico}`;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, Segoe UI, Arial';
  while (ctx.measureText(title).width > W - 90 && title.length > 4) title = `${title.slice(0, -2).trimEnd()}…`;
  ctx.fillText(title, 48, 58);
  ctx.font = '28px system-ui, Segoe UI, Arial';
  ctx.fillStyle = '#334155';
  ctx.fillText(`${main.status} · ${main.pct}%`, 48, 100);
  // barra de progresso
  const bx = 330;
  const bw = W - bx - 40;
  roundRect(ctx, bx, 80, bw, 22, 11);
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  if (main.pct > 0) {
    roundRect(ctx, bx, 80, Math.max(22, (bw * main.pct) / 100), 22, 11);
    ctx.fillStyle = color;
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = MAX_ANISO;
  return tex;
}

function addObraMarker(anchor, list, status) {
  const box = new THREE.Box3().setFromObject(anchor);
  const top = box.max.y;
  const c = box.getCenter(new THREE.Vector3());
  // Balões de blocos vizinhos sobem em degraus para não se sobreporem
  const near = obraMarkers.filter((m) => Math.hypot(m.position.x - c.x, m.position.z - c.z) < 45).length;
  const lift = 16 + near * 16;
  const mat = new THREE.SpriteMaterial({ map: createObraLabelTexture(list, status), depthTest: false, sizeAttenuation: false });
  const sprite = new THREE.Sprite(mat);
  sprite.center.set(0.5, 0);           // a ponta do balão fica no ponto de ancoragem
  sprite.scale.set(0.2, 0.0525, 1);    // tamanho fixo na tela
  sprite.position.set(c.x, top + lift, c.z);
  sprite.renderOrder = 10;
  sprite.userData = { mesh: anchor, obras: list, status };
  campusGroup.add(sprite);
  obraMarkers.push(sprite);

  // haste ligando o telhado ao balão
  const stem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(c.x, top, c.z), new THREE.Vector3(c.x, top + lift, c.z)]),
    new THREE.LineBasicMaterial({ color: statusColor(status) })
  );
  campusGroup.add(stem);
  sprite.userData.stem = stem;
}

function applyObrasToMap() {
  const byRef = new Map();
  for (const mesh of buildingMeshes) {
    mesh.userData.obras = [];
    for (const e of mesh.userData.official || []) {
      if (!e.setor) continue;
      const key = `${e.setor}${String(e.numero).padStart(2, '0')}`;
      if (!byRef.has(key)) byRef.set(key, []);
      byRef.get(key).push(mesh);
    }
  }
  obrasNaoLocalizadas = [];
  const groups = new Map(); // ref -> obras
  for (const o of obras) {
    o.meshes = byRef.get(o.ref) || [];
    if (!o.meshes.length) {
      obrasNaoLocalizadas.push(o);
      continue;
    }
    for (const m of o.meshes) m.userData.obras.push(o);
    if (!groups.has(o.ref)) groups.set(o.ref, []);
    groups.get(o.ref).push(o);
  }
  for (const [ref, list] of groups) {
    const meshes = byRef.get(ref);
    const status = dominantStatus(list);
    for (const m of meshes) {
      m.userData.baseMat = statusMaterial(dominantStatus(m.userData.obras));
      if (m !== selectedMesh && m !== hoveredMesh) m.material = m.userData.baseMat;
    }
    // balão no maior prédio do bloco
    const size = (m) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).lengthSq();
    const anchor = meshes.reduce((a, b) => (size(b) > size(a) ? b : a));
    addObraMarker(anchor, list, status);
  }
  renderObrasPanel();
  const statsEl = document.getElementById('stats');
  statsEl.textContent += ` · ${obras.length} obra${obras.length === 1 ? '' : 's'}`;
}

// --- Elementos de interface (DOM montado com textContent: dados da planilha nunca viram HTML) ---
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function statusPill(status) {
  const p = el('span', 'status-pill', status);
  p.style.background = statusColor(status);
  return p;
}

function progressBar(pct, status) {
  const wrap = el('div', 'progress');
  const bar = el('div', 'progress-bar');
  bar.style.width = `${pct}%`;
  bar.style.background = statusColor(status);
  wrap.append(bar);
  const row = el('div', 'progress-row');
  row.append(wrap, el('span', 'progress-pct', `${pct}%`));
  return row;
}

function renderObrasInCard(mesh) {
  const box = document.getElementById('info-obras');
  box.replaceChildren();
  const list = (mesh.userData.obras || []).slice()
    .sort((a, b) => (STATUS_INFO[b.status]?.prio || 0) - (STATUS_INFO[a.status]?.prio || 0));
  if (!list.length) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  box.append(el('h3', 'obras-title', list.length === 1 ? 'Obra neste bloco' : `Obras neste bloco (${list.length})`));
  const money = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  for (const o of list) {
    const card = el('article', 'obra-card');
    const head = el('div', 'obra-head');
    head.append(statusPill(o.status));
    if (o.tipo) head.append(el('span', 'obra-tipo', o.tipo));
    card.append(head, el('div', 'obra-servico', o.servico), progressBar(o.pct, o.status));
    const dl = el('dl', 'obra-dados');
    const add = (k, v) => {
      if (v === null || v === undefined || v === '') return;
      dl.append(el('dt', null, k), el('dd', null, v));
    };
    add('Início', formatDate(o.inicio));
    add('Previsão de término', formatDate(o.previsao));
    if (o.conclusao) add('Conclusão', formatDate(o.conclusao));
    add('Fiscal', o.responsavel);
    add('Empresa', o.empresa);
    add('Contrato/Processo', o.contrato);
    if (o.valor !== null) add('Valor', money(o.valor));
    card.append(dl);
    if (o.descricao) card.append(el('p', 'obra-desc', o.descricao));
    if (o.observacoes) card.append(el('p', 'obra-obs', o.observacoes));
    if (o.fotos.length) {
      const gal = el('div', 'obra-fotos');
      o.fotos.forEach((src, i) => {
        const img = el('img');
        img.src = src;
        img.alt = `${o.servico} — foto ${i + 1}`;
        img.loading = 'lazy';
        img.addEventListener('click', () => openLightbox(o, i));
        gal.append(img);
      });
      card.append(gal);
    }
    card.append(el('div', 'obra-rodape', `${o.id}${o.atualizacao ? ` · atualizado em ${formatDate(o.atualizacao)}` : ''}`));
    box.append(card);
  }
}

function renderObrasPanel() {
  const filters = document.getElementById('obras-filters');
  const listEl = document.getElementById('obras-list');
  const source = document.getElementById('obras-source');
  filters.replaceChildren();
  listEl.replaceChildren();

  const counts = {};
  for (const o of obras) counts[o.status] = (counts[o.status] || 0) + 1;
  const chip = (label, status, n) => {
    const b = el('button', `chip${obrasStatusFilter === status ? ' active' : ''}`);
    if (status) {
      const dot = el('span', 'dot');
      dot.style.background = statusColor(status);
      b.append(dot);
    }
    b.append(document.createTextNode(`${label} (${n})`));
    b.addEventListener('click', () => {
      obrasStatusFilter = status;
      for (const m of obraMarkers) {
        const show = !status || m.userData.obras.some((o) => o.status === status);
        m.visible = show;
        m.userData.stem.visible = show;
      }
      renderObrasPanel();
    });
    return b;
  };
  filters.append(chip('Todas', null, obras.length));
  for (const st of STATUS_ORDER) if (counts[st]) filters.append(chip(st, st, counts[st]));

  const visible = obras
    .filter((o) => !obrasStatusFilter || o.status === obrasStatusFilter)
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.pct - a.pct);
  for (const o of visible) {
    const li = el('li', o.meshes.length ? '' : 'sem-bloco');
    const dot = el('span', 'dot');
    dot.style.background = statusColor(o.status);
    const txt = el('div', 'obra-li-text');
    txt.append(el('div', 'obra-li-title', o.servico));
    const blocoNome = o.meshes.length ? officialDisplayName(o.meshes[0].userData.official) : `Bloco ${o.ref || '?'} não encontrado`;
    txt.append(el('div', 'obra-li-sub', `${blocoNome} · ${o.pct}%`));
    li.append(dot, txt);
    if (o.meshes.length) li.addEventListener('click', () => focusOnBuilding(o.meshes[0]));
    listEl.append(li);
  }
  if (!visible.length) listEl.append(el('li', 'vazio', obrasLoadError ? 'Planilha indisponível.' : 'Nenhuma obra.'));

  const parts = [`Fonte: ${obrasSourceLabel}`];
  if (obrasLoadError) parts.push(`Erro ao ler a planilha (${obrasLoadError.message}).`);
  if (obrasNaoLocalizadas.length) {
    parts.push(`Atenção: ${obrasNaoLocalizadas.length} obra(s) com setor/nº que não existe no mapa oficial: ${obrasNaoLocalizadas.map((o) => o.id || o.servico).join(', ')}.`);
  }
  source.textContent = parts.join('\n');

  const mobileObrasLabel = document.getElementById('btn-obras-label');
  if (mobileObrasLabel) {
    mobileObrasLabel.textContent = obras.length ? `Obras (${obras.length})` : 'Obras';
  }
}

const obrasPanel = document.getElementById('obras-panel');
const obrasToggleBtn = document.getElementById('obras-toggle');
const mobileObrasBtn = document.getElementById('btn-obras-mobile');
const searchBackdrop = document.getElementById('search-backdrop');

function syncMobileSheetClasses() {
  if (isDesktopLayout()) {
    document.body.classList.remove('sheet-open', 'sheet-expanded');
    return;
  }
  const infoOpen = !infoCard.classList.contains('hidden');
  const obrasOpen = !obrasPanel.classList.contains('collapsed');
  const anyOpen = infoOpen || obrasOpen;
  const anyExpanded = (infoOpen && infoCard.classList.contains('expanded'))
    || (obrasOpen && obrasPanel.classList.contains('expanded'));
  document.body.classList.toggle('sheet-open', anyOpen);
  document.body.classList.toggle('sheet-expanded', anyExpanded);
}

function setObrasPanelOpen(open) {
  obrasPanel.classList.toggle('collapsed', !open);
  if (!open) obrasPanel.classList.remove('expanded');
  obrasToggleBtn.textContent = open ? (isMobileLayout() ? '×' : '–') : '+';
  if (mobileObrasBtn) mobileObrasBtn.classList.toggle('active', open);
  if (open && isMobileLayout()) {
    hideInfoCard();
    closeMobileSearch();
  }
  syncMobileSheetClasses();
}

// Gesto de arrastar (drag-to-expand / drag-to-dismiss) nos bottom sheets no mobile
function setupSheetDrag(sheetEl, onClose) {
  const dragZone = sheetEl.querySelector('.sheet-drag-zone');
  if (!dragZone) return;

  let startY = 0;
  let startHeight = 0;
  let dragging = false;
  let moved = false;

  dragZone.addEventListener('pointerdown', (e) => {
    if (isDesktopLayout()) return;
    if (e.target.closest('button')) return;
    dragging = true;
    moved = false;
    startY = e.clientY;
    startHeight = sheetEl.getBoundingClientRect().height;
    sheetEl.classList.add('dragging');
    try { dragZone.setPointerCapture(e.pointerId); } catch {}
  });

  dragZone.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 6) moved = true;
    if (!moved) return;

    const vh = window.innerHeight;
    const nextH = startHeight - dy;
    if (nextH < vh * 0.30) {
      // Puxando abaixo do mínimo: desliza para baixo para dar feedback de fechamento
      const drop = Math.max(0, vh * 0.30 - nextH);
      sheetEl.style.height = `${Math.round(vh * 0.30)}px`;
      sheetEl.style.transform = `translateY(${Math.round(drop)}px)`;
    } else {
      const clamped = Math.min(vh * 0.88, nextH);
      sheetEl.style.height = `${Math.round(clamped)}px`;
      sheetEl.style.transform = '';
    }
  });

  function finishDrag(e) {
    if (!dragging) return;
    dragging = false;
    sheetEl.classList.remove('dragging');
    const dy = e ? e.clientY - startY : 0;
    const finalH = sheetEl.getBoundingClientRect().height;
    sheetEl.style.height = '';
    sheetEl.style.transform = '';

    if (!moved) {
      // Toque simples na alça alterna meia-altura <-> expandido
      sheetEl.classList.toggle('expanded');
      syncMobileSheetClasses();
      return;
    }

    const vh = window.innerHeight;
    if (dy > 110 || finalH < vh * 0.27) {
      onClose();
    } else if (dy < -60 || finalH > vh * 0.64) {
      sheetEl.classList.add('expanded');
      syncMobileSheetClasses();
    } else {
      sheetEl.classList.remove('expanded');
      syncMobileSheetClasses();
    }
  }

  dragZone.addEventListener('pointerup', finishDrag);
  dragZone.addEventListener('pointercancel', finishDrag);
}

setupSheetDrag(obrasPanel, () => setObrasPanelOpen(false));
setupSheetDrag(infoCard, hideInfoCard);

obrasToggleBtn.addEventListener('click', () => {
  setObrasPanelOpen(obrasPanel.classList.contains('collapsed'));
});

if (mobileObrasBtn) {
  mobileObrasBtn.addEventListener('click', () => {
    obrasPanel.classList.remove('expanded');
    setObrasPanelOpen(true);
  });
}

// Mobile-first: #obras-panel começa recolhido no HTML; em desktop (min-width: 769px) abre por padrão
setObrasPanelOpen(isDesktopLayout());

desktopMq.addEventListener('change', (e) => {
  setObrasPanelOpen(e.matches);
  syncMobileSheetClasses();
});

// --- Galeria de fotos (tela cheia) ---
const lightbox = document.getElementById('lightbox');
const lbImg = document.getElementById('lb-img');
const lbCaption = document.getElementById('lb-caption');
let lbState = null;
function showLightboxPhoto() {
  const { obra, i } = lbState;
  lbImg.src = obra.fotos[i];
  lbCaption.textContent = `${obra.servico} — foto ${i + 1} de ${obra.fotos.length}`;
}
function openLightbox(obra, i) {
  lbState = { obra, i };
  showLightboxPhoto();
  lightbox.classList.remove('hidden');
}
function stepLightbox(d) {
  if (!lbState) return;
  const n = lbState.obra.fotos.length;
  lbState.i = (lbState.i + d + n) % n;
  showLightboxPhoto();
}
const closeLightbox = () => { lightbox.classList.add('hidden'); lbState = null; };
document.getElementById('lb-close').addEventListener('click', closeLightbox);
document.getElementById('lb-prev').addEventListener('click', () => stepLightbox(-1));
document.getElementById('lb-next').addEventListener('click', () => stepLightbox(1));
lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLightbox(); });
let lbTouchStartX = null;
lightbox.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1) lbTouchStartX = e.touches[0].clientX;
}, { passive: true });
lightbox.addEventListener('touchend', (e) => {
  if (lbTouchStartX === null || !lbState) return;
  const dx = e.changedTouches[0].clientX - lbTouchStartX;
  lbTouchStartX = null;
  if (Math.abs(dx) > 45) stepLightbox(dx < 0 ? 1 : -1);
}, { passive: true });
window.addEventListener('keydown', (e) => {
  if (!lbState) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') stepLightbox(-1);
  if (e.key === 'ArrowRight') stepLightbox(1);
});

// Prédio sob o ponteiro: balões de obra têm prioridade sobre os prédios
function pickBuilding() {
  raycaster.setFromCamera(pointer, camera);
  const markerHit = raycaster.intersectObjects(obraMarkers.filter((m) => m.visible), false)[0];
  if (markerHit) return markerHit.object.userData.mesh;
  const hit = raycaster.intersectObjects(buildingMeshes, false)[0];
  return hit ? hit.object : null;
}

renderer.domElement.addEventListener('pointermove', (e) => {
  // Em telas touch, não exibir tooltip flutuante nem fazer raycast contínuo de hover
  if (e.pointerType !== 'mouse') return;

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;

  const picked = pickBuilding();
  const hits = picked ? [{ object: picked }] : [];

  if (hoveredMesh && hoveredMesh !== selectedMesh) {
    hoveredMesh.material = hoveredMesh.userData.baseMat;
  }

  if (hits.length > 0) {
    hoveredMesh = hits[0].object;
    if (hoveredMesh !== selectedMesh) hoveredMesh.material = matHighlight;
    tooltip.textContent = hoveredMesh.userData.name;
    tooltip.style.left = `${e.clientX}px`;
    tooltip.style.top = `${e.clientY}px`;
    tooltip.classList.remove('hidden');
    renderer.domElement.style.cursor = 'pointer';
  } else {
    hoveredMesh = null;
    tooltip.classList.add('hidden');
    renderer.domElement.style.cursor = 'grab';
  }
});

let pointerDownPos = { x: 0, y: 0 };
const activePointers = new Set();
let wasMultiTouch = false;

renderer.domElement.addEventListener('pointerdown', (e) => {
  activePointers.add(e.pointerId);
  if (activePointers.size > 1) wasMultiTouch = true;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  cameraTargetAnim = null;
  if (document.activeElement === searchInput || document.body.classList.contains('search-open')) {
    closeMobileSearch();
  }
});

renderer.domElement.addEventListener('pointercancel', (e) => {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) wasMultiTouch = false;
});

renderer.domElement.addEventListener('pointerup', (e) => {
  activePointers.delete(e.pointerId);
  const multi = wasMultiTouch;
  if (activePointers.size === 0) wasMultiTouch = false;
  if (multi) return; // ignora fim de pinch-to-zoom / pan com 2 dedos

  const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  const tapTolerance = e.pointerType === 'mouse' ? 5 : 12;
  if (moved > tapTolerance) return; // ignorar arrasto de câmera

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  const picked = pickBuilding();
  if (picked) selectBuilding(picked);
  else {
    hideInfoCard();
    if (isMobileLayout()) setObrasPanelOpen(false);
  }
});

// --- UI: busca e reset ---

document.getElementById('btn-reset').addEventListener('click', resetCamera);
const mobileResetBtn = document.getElementById('btn-reset-mobile');
if (mobileResetBtn) mobileResetBtn.addEventListener('click', resetCamera);
document.getElementById('info-close').addEventListener('click', hideInfoCard);

const searchInput = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');
const searchClearBtn = document.getElementById('search-clear');

function closeMobileSearch() {
  document.body.classList.remove('search-open');
  if (searchBackdrop) searchBackdrop.classList.add('hidden');
  searchResults.classList.add('hidden');
  searchInput.blur();
}

function updateSearchClearBtn() {
  if (!searchClearBtn) return;
  const hasValue = searchInput.value.trim().length > 0;
  const isOpen = document.body.classList.contains('search-open');
  searchClearBtn.classList.toggle('hidden', !(hasValue || (isOpen && isMobileLayout())));
}

searchInput.addEventListener('focus', () => {
  if (isMobileLayout()) {
    setObrasPanelOpen(false);
    hideInfoCard();
    document.body.classList.add('search-open');
    if (searchBackdrop) searchBackdrop.classList.remove('hidden');
  }
  updateSearchClearBtn();
});

if (searchBackdrop) {
  searchBackdrop.addEventListener('click', closeMobileSearch);
}

if (searchClearBtn) {
  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchResults.innerHTML = '';
    closeMobileSearch();
    updateSearchClearBtn();
  });
}

searchInput.addEventListener('input', () => {
  updateSearchClearBtn();
  const q = searchInput.value.trim().toLowerCase();
  searchResults.innerHTML = '';
  if (!q) {
    searchResults.classList.add('hidden');
    return;
  }

  const seen = new Set();
  const matches = buildingMeshes
    .filter((m) => {
      if (!m.userData.official) return false;
      if (!m.userData.name.toLowerCase().includes(q)) return false;
      if (seen.has(m.userData.name)) return false;
      seen.add(m.userData.name);
      return true;
    })
    .slice(0, 10);

  if (matches.length === 0) {
    searchResults.classList.add('hidden');
    return;
  }

  matches.forEach((mesh) => {
    const li = document.createElement('li');
    li.textContent = mesh.userData.name;
    li.addEventListener('click', () => {
      focusOnBuilding(mesh);
      searchInput.value = mesh.userData.name;
      closeMobileSearch();
      updateSearchClearBtn();
    });
    searchResults.appendChild(li);
  });
  searchResults.classList.remove('hidden');
});

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (obrasToggleBtn) {
    const open = !obrasPanel.classList.contains('collapsed');
    obrasToggleBtn.textContent = open ? (isMobileLayout() ? '×' : '–') : '+';
  }
}

window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

// --- Loop de renderização ---
function animate() {
  requestAnimationFrame(animate);
  if (cameraTargetAnim) {
    camera.position.lerp(cameraTargetAnim.pos, 0.08);
    controls.target.lerp(cameraTargetAnim.target, 0.08);
    if (
      camera.position.distanceTo(cameraTargetAnim.pos) < 0.8 &&
      controls.target.distanceTo(cameraTargetAnim.target) < 0.8
    ) {
      cameraTargetAnim = null;
    }
  }
  controls.update();
  renderer.render(scene, camera);
}

Promise.all([loadOfficialNames(), loadObras(), USE_FACADE_TEXTURES ? loadFacadeConfig() : Promise.resolve()])
  .then(() => loadCampus('sede'))
  .then(applyObrasToMap);
animate();
