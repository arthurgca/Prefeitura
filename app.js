import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Para adicionar um campus: uma entrada aqui e os arquivos de mapa, nomes e ajustes (ver README).
// A chave aparece no link (?campus=ccbs); `planilha` é o nome do campus na lista de blocos (dados/blocos.csv).
const CAMPUSES = {
  sede: {
    planilha: 'Sede',
    nome: 'Campus Sede',
    descricao: 'Campus principal da UFCG, no bairro de Bodocongó.',
    cidade: 'Campina Grande - PB',
    endereco: 'Rua Aprígio Veloso, 882',
    blocos: 119, // blocos numerados no mapa oficial
    file: './mapas/osm/ufcg_sede.geojson',
    nomes: './mapas/oficiais/nomes_oficiais.json',
    ajustes: './mapas/oficiais/ajustes_manuais.json',
    center: { lon: -35.9092, lat: -7.2142 },
    limites: ['way/138277880'], // terrenos do campus (polígonos amenity=university)
    portaria: { x: -58.1, z: 320.0 } // pórtico 3D da entrada principal (addEntranceGate)
  },
  ccbs: {
    planilha: 'CCBS',
    nome: 'CCBS',
    descricao: 'Centro de Ciências Biológicas e da Saúde.',
    cidade: 'Campina Grande - PB',
    endereco: 'Avenida Juvência Arruda, 795',
    blocos: 15,
    file: './mapas/osm/ufcg_ccbs.geojson',
    nomes: './mapas/oficiais/nomes_ccbs.json',
    ajustes: './mapas/oficiais/ajustes_ccbs.json',
    center: { lon: -35.9189, lat: -7.2114 },
    limites: ['way/666353648', 'extra/ccbs-terreno-norte'], // um terreno de cada lado da avenida
    portaria: null
  },
  'sousa-centro': {
    planilha: 'Sousa Centro',
    nome: 'Sousa - Centro',
    descricao: 'Centro de Ciências Jurídicas e Sociais, unidade do centro da cidade.',
    cidade: 'Sousa - PB',
    endereco: 'Rua Sinfrônio Nazaré, 38',
    blocos: 23,
    file: './mapas/osm/ufcg_sousa_centro.geojson',
    nomes: './mapas/oficiais/nomes_sousa_centro.json',
    ajustes: './mapas/oficiais/ajustes_sousa_centro.json',
    center: { lon: -38.22815, lat: -6.763 },
    limites: ['extra/sousa-centro-terreno'],
    portaria: null
  },
  'sousa-br230': {
    planilha: 'Sousa BR-230',
    nome: 'Sousa - BR-230',
    descricao: 'Centro de Ciências Jurídicas e Sociais, unidade às margens da BR-230.',
    cidade: 'Sousa - PB',
    endereco: 'Rua Dr. Elias Douétts, BR-230',
    blocos: 16,
    file: './mapas/osm/ufcg_sousa_br230.geojson',
    nomes: './mapas/oficiais/nomes_sousa_br230.json',
    ajustes: './mapas/oficiais/ajustes_sousa_br230.json',
    center: { lon: -38.2593, lat: -6.78473 },
    limites: ['way/244635239'],
    faixaVias: 110, // m: alcança a rodovia inteira (padrão: ROAD_CONTEXT)
    portaria: null
  }
};

// --- GovBR-DS ---
const rootStyle = getComputedStyle(document.documentElement);
/** Valor final de um token do GovBR-DS, para o canvas e o Three.js (no CSS, use var(--…)). */
const token = (name) => rootStyle.getPropertyValue(name).trim();
const UI_FONT = token('--font-family-base') || 'sans-serif';

/** Cria um web component <br-*>. Os textos vão como atributo ou textContent, nunca como HTML. */
function ds(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children);
  return e;
}
const dsMessage = (state, message) => ds('br-message', { state, message, 'show-icon': true });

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
const desktopMq = window.matchMedia('(min-width: 769px) and (min-height: 480px)');
const finePointerMq = window.matchMedia('(hover: hover) and (pointer: fine)');
const isDesktopLayout = () => desktopMq.matches;
const isMobileLayout = () => !desktopMq.matches;
const isHighEndDesktop = desktopMq.matches && finePointerMq.matches;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  console.error('Falha ao inicializar WebGL:', err);
  const msg = document.createElement('div');
  msg.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:var(--background);z-index:100;';
  msg.append(dsMessage('danger', 'Seu navegador ou dispositivo não suporta WebGL para exibir o mapa 3D. Tente outro navegador.'));
  document.body.appendChild(msg);
  throw err;
}
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isHighEndDesktop ? 2 : 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Sol e geometria do campus são estáticos: gera o shadow map sob demanda em vez de 60x por segundo
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
container.appendChild(renderer.domElement);
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

let webglContextLost = false;
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  webglContextLost = true;
  const statsEl = document.getElementById('stats');
  if (statsEl) statsEl.replaceChildren(dsMessage('warning', 'Contexto gráfico pausado. Recarregue a página se o mapa não voltar.'));
}, false);
renderer.domElement.addEventListener('webglcontextrestored', () => {
  webglContextLost = false;
  renderer.shadowMap.needsUpdate = true;
}, false);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.minDistance = 25;
controls.maxDistance = 1200;
// O OrbitControls cuida só do giro com o mouse (botão direito/do meio, ou Ctrl/Shift + arrastar).
// Mover, zoom e gestos de toque ficam na seção "Navegação", ancorados no chão do mapa.
controls.enablePan = false;
controls.enableZoom = false;
controls.mouseButtons = {
  LEFT: THREE.MOUSE.PAN, // com enablePan = false só responde a Ctrl/Shift, que viram giro
  MIDDLE: THREE.MOUSE.ROTATE,
  RIGHT: THREE.MOUSE.ROTATE
};
controls.touches = { ONE: null, TWO: null };

// --- Céu e sol (manhã clara, sol a leste-nordeste) ---
// Sol das ~9h: baixo o bastante para sombras longas que dão volume aos blocos
const SUN_ELEVATION = 40; // graus acima do horizonte
const SUN_AZIMUTH = 65;   // graus a partir do norte, sentido horário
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
scene.environmentIntensity = 0.42;
envSky.geometry.dispose();
envSky.material.dispose();
pmrem.dispose();

// --- Luzes (ambiente mais baixo = sombras com mais contraste) ---
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x9a8a6a, 0.32);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfff1dc, 3.0);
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
const pbrTextureCache = new Map();
function loadPbrTexture(id, file, repeat, srgb = false) {
  const key = `${id}/${file}:${repeat}:${srgb ? 1 : 0}`;
  if (pbrTextureCache.has(key)) return pbrTextureCache.get(key);
  const t = pbrLoader.load(`${PBR_DIR}/${id}/${file}`);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = MAX_ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  pbrTextureCache.set(key, t);
  return t;
}
/** repeat: 1 para geometrias com UV já em "ladrilhos"; 1/tamanho(m) para UV em metros. */
function makePbrMaterial(id, { repeat = 1, color = 0xffffff, normalScale = 1, roughness = 1, useMap = true, ...rest } = {}) {
  return new THREE.MeshStandardMaterial({
    map: useMap ? loadPbrTexture(id, 'color.jpg', repeat, true) : null,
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
// Cor clara e quente; da textura só aproveita o relevo e a rugosidade (sem baixar color.jpg)
const groundMat = makePbrMaterial('Asphalt033', { repeat: GROUND_SIZE / 14, color: 0xc4bcab, normalScale: 0.5, useMap: false });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.2;
ground.receiveShadow = true;
scene.add(ground);

// --- Estado da cena ---
let campusGroup = new THREE.Group();
scene.add(campusGroup);

let buildingMeshes = [];
let currentCampusKey = null;
let loadSequence = 0; // descarta o carregamento de um campus se outro foi aberto no meio
let hoveredMesh = null;
let selectedMesh = null;
let cameraTargetAnim = null;
let mapVisible = false; // false na tela inicial: nada é desenhado nem responde ao teclado
let texturesEnabled = true;
const textureLoader = new THREE.TextureLoader();

// --- Materiais dos Prédios (Sólidos e Texturas Reais da UFCG) ---
const matDefault = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72, metalness: 0.05 });
const matNamed = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.55, metalness: 0.08 });
const matHighlight = new THREE.MeshStandardMaterial({ color: token('--blue-warm-vivid-20'), roughness: 0.4, metalness: 0.1 });
const matSelected = new THREE.MeshStandardMaterial({ color: token('--active'), roughness: 0.4, metalness: 0.1 });
// Contorno bem leve: a separação telhado/parede já vem da luz
const matEdge = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.16 });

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
// Vêm dos mapas oficiais da UFCG (mapas/oficiais/*.pdf, Prefeitura Universitária), associados aos
// contornos do OSM. Os nomes do OSM não são exibidos.
const SECTOR_LABEL = { A: 'Setor A', B: 'Setor B', C: 'Setor C', D: 'Setor D', E: 'Setor Esportivo' };
// Os ajustes (prédios inexistentes, nomes, alturas e extras) têm prioridade sobre os nomes oficiais
async function loadOfficialNames(cfg) {
  const info = { nomes: {}, removidos: new Set(), alturas: {}, extras: [] };
  const getJson = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  const [nomes, ajustes] = await Promise.allSettled([getJson(cfg.nomes), getJson(cfg.ajustes)]);
  if (nomes.status === 'fulfilled') Object.assign(info.nomes, nomes.value.predios);
  else console.warn('Não foi possível carregar os nomes oficiais; os prédios ficarão sem nome.', nomes.reason);
  if (ajustes.status === 'fulfilled') {
    const adj = ajustes.value;
    Object.assign(info.nomes, adj.nomes);
    info.removidos = new Set(Object.keys(adj.remover || {}));
    info.alturas = adj.alturas || {};
    info.extras = adj.extras || []; // prédios, pisos e caminhos que não estão no OSM (GeoJSON em lon/lat)
  } else {
    console.warn('Não foi possível carregar os ajustes manuais dos prédios.', ajustes.reason);
  }
  return info;
}

// Nome exibido: os nomes oficiais distintos daquele prédio, unidos por " / "
function officialDisplayName(entries) {
  return [...new Set(entries.map((e) => e.nome))].join(' / ');
}

// --- Prédios sem textura (visual de maquete) ---
// As fotos de fachada (predios.json + mapas/texturas/predios/) ficam guardadas para depois:
// basta trocar para true para religar.
const USE_FACADE_TEXTURES = false;
const FLOOR_HEIGHT = 3.6;
const NEUTRAL_MODULE_WIDTH = 4;

// --- Acabamento procedural (shaders) ---
// Ruído de valor barato, usado no chão (quebra a repetição) e nada mais
const GLSL_NOISE = /* glsl */ `
float pu_hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float pu_vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(pu_hash12(i), pu_hash12(i + vec2(1.0, 0.0)), u.x),
             mix(pu_hash12(i + vec2(0.0, 1.0)), pu_hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

/**
 * Paredes de maquete: faixas de janelas por pavimento (módulos de 4 m) e escurecimento na base
 * (sombra de contato). Lê o atributo aFacade = (u em módulos ao longo da parede, -, altura do prédio);
 * altura 0 desliga as janelas (platibandas).
 */
function enhanceWallMaterial(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFacade;\nvarying vec3 vFacade;\nvarying float vLocalY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = aFacade;\nvLocalY = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFacade;
varying float vLocalY;
float pu_band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float h = vFacade.z;
  float y = vLocalY;
  if (h > 0.5) {
    const float FL = ${FLOOR_HEIGHT.toFixed(2)};
    float idx = floor(y / FL);
    float fy = y - idx * FL;
    float fx = fract(vFacade.x);
    float fits = step(idx * FL + 2.45, h - 0.3);
    float win = pu_band(fy, 0.95, 2.45) * pu_band(fx, 0.08, 0.92) * (1.0 - pu_band(fx, 0.49, 0.51)) * fits;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.32, 0.38), win * 0.82);
    // laje entre pavimentos
    float slab = pu_band(fy, 0.0, 0.16) * step(0.5, idx) * step(y, h - 0.2);
    diffuseColor.rgb *= 1.0 - slab * 0.1;
  }
  // sombra de contato com o chão
  diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 2.6, y));
}`);
  };
  mat.customProgramCacheKey = () => 'pu-wall';
  return mat;
}

/** Pisos naturais: mistura duas escalas da textura e manchas amplas de cor (sem grade de repetição). */
function enhanceGroundMaterial(mat, { patch = 0.18, dry = 0.35 } = {}) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;\n${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `
#ifdef USE_MAP
  float pu_bl = pu_vnoise(vGroundXZ / 21.0);
  vec4 pu_a = texture2D(map, vMapUv);
  vec4 pu_b = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.41 + vec2(0.37, 0.11));
  diffuseColor *= mix(pu_a, pu_b, smoothstep(0.3, 0.7, pu_bl));
#endif
{
  float n1 = pu_vnoise(vGroundXZ / 46.0);
  float n2 = pu_vnoise(vGroundXZ / 11.0 + 7.3);
  diffuseColor.rgb *= 1.0 + ${patch.toFixed(3)} * ((n1 * 0.7 + n2 * 0.3) * 2.0 - 1.0);
  float n3 = pu_vnoise(vGroundXZ / 70.0 + 19.1);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.02, 0.78), smoothstep(0.55, 0.85, n3) * ${dry.toFixed(3)});
}`);
  };
  mat.customProgramCacheKey = () => `pu-ground-${patch}-${dry}`;
  return mat;
}

const matWallPlain = enhanceWallMaterial(new THREE.MeshStandardMaterial({ color: 0xeeebe4, roughness: 0.85, metalness: 0 }));
// Telhado um pouco mais escuro e frio que as paredes: as quinas se destacam pela luz
const matRoofPlain = new THREE.MeshStandardMaterial({ color: 0xb4b2ac, roughness: 0.95, metalness: 0 });
const matRoofDetail = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.8, metalness: 0.05 });
const matApron = new THREE.MeshStandardMaterial({ color: 0xd8d4cb, roughness: 0.95, metalness: 0 });
const plainBuildingMat = [matRoofPlain, matWallPlain]; // grupos do ExtrudeGeometry: 0 = tampas, 1 = paredes

// --- Fachadas por prédio (configuradas em ./mapas/texturas/predios.json) ---
// Só prédios com foto confirmada recebem imagem real; os demais usam a fachada neutra gerada abaixo.
const FACADE_CONFIG_URL = './mapas/texturas/predios.json';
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

// Texturas recortadas da portaria principal (originadas de Entrada.png)
function loadGateTexture(path) {
  const tex = textureLoader.load(path);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = MAX_ANISO;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const entradaWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
const entradaBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d3582, roughness: 0.55 });
const entradaGlassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.6 });

const entradaLeftFrontTex = new THREE.MeshStandardMaterial({
  map: loadGateTexture('./mapas/texturas/fachadas/entrada_esq.jpg'),
  roughness: 0.65
});
const entradaRightFrontTex = new THREE.MeshStandardMaterial({
  map: loadGateTexture('./mapas/texturas/fachadas/entrada_dir.jpg'),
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
// Todas as texturas PBR de vias e áreas usam repeat 1 para compartilhar os mesmos objetos de textura
// na GPU; a escala em metros vai nas UVs (addRoadRibbon e ShapeGeometry em loadCampus).
const COBBLE_TILE = 1.6;   // m por repetição do paralelepípedo
const SIDEWALK_TILE = 3.0;
const ASPHALT_TILE = 7.0;
const matCobbleRoad = makePbrMaterial('PavingStones070', { color: 0xe7e1d6, normalScale: 1.2 });
const matCobbleParking = makePbrMaterial('PavingStones070', { color: 0xdcd6ca, normalScale: 1.1 });
const matSidewalk = makePbrMaterial('PavingStones136', { color: 0xe2ddd3, normalScale: 0.8 });
const matAsphaltRoad = makePbrMaterial('Road012A', { color: 0xb5b5b5, normalScale: 0.8 });
const matYellowCurb = new THREE.MeshStandardMaterial({ color: 0xd4a72c, roughness: 0.82 });

// Pisos de áreas (escala de ladrilho aplicada nas UVs da ShapeGeometry)
const matCampusGround = makePbrMaterial('Ground037', { color: 0xd8cfae, normalScale: 0.9 });
const matConcrete = new THREE.MeshStandardMaterial({ color: 0xcfccc4, roughness: 0.95, metalness: 0 });
const matGrass = makePbrMaterial('Grass004', { color: 0xc9cf98, normalScale: 0.8 });
const matWood = makePbrMaterial('Grass004', { color: 0x8f9e62, normalScale: 0.8 });
const matScrub = makePbrMaterial('Ground037', { color: 0xb7b48c, normalScale: 0.9 });
const matPitchGrass = makePbrMaterial('Grass004', { color: 0xa9c98a, normalScale: 0.5 });
enhanceGroundMaterial(matCampusGround, { patch: 0.14, dry: 0.25 });
enhanceGroundMaterial(matGrass, { patch: 0.2, dry: 0.4 });
enhanceGroundMaterial(matWood, { patch: 0.18, dry: 0.2 });
enhanceGroundMaterial(matScrub, { patch: 0.16, dry: 0.3 });
enhanceGroundMaterial(matPitchGrass, { patch: 0.08, dry: 0 });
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

// Piso de cada área do OSM (null = não desenhar). y evita sobreposição; tile = tamanho do ladrilho (m).
function pickAreaMaterial(props) {
  if (props.natural === 'water' || props.water) return { mat: matWater, y: 0.05 };
  // Campo seco do entorno: mesmo solo do campus
  if (props.amenity === 'university' || props.natural === 'grassland') return { mat: matCampusGround, y: 0.01, tile: 13 };
  if (props.amenity === 'parking') return { mat: matCobbleParking, y: 0.08, tile: COBBLE_TILE };
  // Pisos de pedestre (áreas cimentadas/pavimentadas): logo abaixo das calçadas (0.11)
  if (props['area:highway'] || (props.highway === 'pedestrian' && props.area === 'yes')) {
    return props.surface === 'concrete'
      ? { mat: matConcrete, y: 0.09 }
      : { mat: matSidewalk, y: 0.09, tile: SIDEWALK_TILE };
  }
  if (props.leisure === 'track') {
    return props.surface === 'grass'
      ? { mat: matPitchGrass, y: 0.06, tile: 3 }
      : { mat: matTrack, y: 0.06 };
  }
  if (props.leisure === 'pitch' || props.sport) {
    if (props.surface === 'grass' || (!props.surface && props.sport === 'soccer')) return { mat: matPitchGrass, y: 0.07, tile: 3 };
    if (props.surface === 'dirt') return { mat: matPitchDirt, y: 0.07 };
    if (props.surface === 'sand') return { mat: matPitchSand, y: 0.07 };
    return { mat: matCourt, y: 0.07 };
  }
  if (props.natural === 'wood') return { mat: matWood, y: 0.04, tile: 4 };
  if (props.natural === 'scrub') return { mat: matScrub, y: 0.04, tile: 6 };
  if (props.natural === 'bare_ground') return { mat: matPitchDirt, y: 0.06 };
  if (props.leisure || props.landuse === 'grass' || props.landuse === 'meadow') return { mat: matGrass, y: 0.04, tile: 4 };
  return null;
}

// Constrói uma malha 3D contínua de rua (com juntas arredondadas e meio-fio opcional)
// Quando `batches` é passado, acumula as geometrias por material para mesclar em poucos draw calls.
function addRoadRibbon(pts, width, yLevel, material, tileSizeMeters, withYellowCurb = false, stretchU = false, withJoints = true, curbKeep = null, batches = null) {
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
    if (batches) {
      if (!batches.byMat.has(material)) batches.byMat.set(material, []);
      batches.byMat.get(material).push(geo);
    } else {
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      campusGroup.add(mesh);
    }
  }

  if (curbPositions.length > 0) {
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
    cGeo.setAttribute('normal', new THREE.Float32BufferAttribute(curbNormals, 3));
    cGeo.setIndex(curbIndices);
    if (batches) {
      batches.curbs.push(cGeo);
    } else {
      const cMesh = new THREE.Mesh(cGeo, matYellowCurb);
      cMesh.receiveShadow = true;
      campusGroup.add(cMesh);
    }
  }
}

// Mescla todas as geometrias de vias e meios-fios por material (reduz ~250 draw calls para ~5)
function finishRoadBatches(batches) {
  for (const [mat, geos] of batches.byMat) {
    if (!geos.length) continue;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      campusGroup.add(mesh);
    }
  }
  if (batches.curbs.length) {
    const mergedCurbs = mergeGeometries(batches.curbs, false);
    batches.curbs.forEach((g) => g.dispose());
    if (mergedCurbs) {
      const cMesh = new THREE.Mesh(mergedCurbs, matYellowCurb);
      cMesh.receiveShadow = true;
      campusGroup.add(cMesh);
    }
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

// =====================================================================
// --- Acabamento dos blocos: platibanda, volumes no telhado, siglas e calçada ---
// =====================================================================
const PARAPET_H = 0.6;   // altura da platibanda (m)
const PARAPET_T = 0.35;  // espessura
const APRON_W = 1.2;     // faixa de piso ao redor do prédio
const LABEL_FADE = { near: 230, far: 400 }; // siglas somem ao afastar a câmera
let roofLabels = [];

// Contorno [{x,z}] aberto e sem pontos repetidos
function cleanRing(ring) {
  const out = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.05) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) <= 0.05) out.pop();
  return out;
}

function ringSignedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

/** Desloca o contorno t metros para dentro (t < 0: para fora), com quinas em meia-esquadria limitada. */
function offsetRing(pts, t) {
  const n = pts.length;
  const s = ringSignedArea(pts) > 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const la = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const lb = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const n1x = (-(p1.z - p0.z) / la) * s;
    const n1z = ((p1.x - p0.x) / la) * s;
    const n2x = (-(p2.z - p1.z) / lb) * s;
    const n2z = ((p2.x - p1.x) / lb) * s;
    let mx = n1x + n2x;
    let mz = n1z + n2z;
    const lm = Math.hypot(mx, mz);
    if (lm < 1e-6) {
      mx = n1x;
      mz = n1z;
    } else {
      mx /= lm;
      mz /= lm;
    }
    const cos = Math.max(mx * n1x + mz * n1z, 1 / 3);
    out.push({ x: p1.x + (mx * t) / cos, z: p1.z + (mz * t) / cos });
  }
  return out;
}

// Eixos do prédio (ao longo da maior parede) e retângulo envolvente nesses eixos
function footprintFrame(pts) {
  let best = -1;
  let ang = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > best) {
      best = len;
      ang = Math.atan2(b.z - a.z, b.x - a.x);
    }
  }
  let ux = Math.cos(ang);
  let uz = Math.sin(ang);
  const extents = (ax, az) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      const v = p.x * ax + p.z * az;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return [lo, hi];
  };
  let [u0, u1] = extents(ux, uz);
  let [v0, v1] = extents(-uz, ux);
  if (v1 - v0 > u1 - u0) {
    // o lado mais comprido é o outro eixo
    [ux, uz] = [-uz, ux];
    [u0, u1, v0, v1] = [v0, v1, -u1, -u0];
  }
  const vx = -uz;
  const vz = ux;
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  return {
    ux, uz, vx, vz,
    long: u1 - u0,
    short: v1 - v0,
    cx: ux * um + vx * vm,
    cz: uz * um + vz * vm,
    area: Math.abs(ringSignedArea(pts))
  };
}

// Texto pintado no telhado: a sigla ("AA - REITORIA" -> "AA", "AF 1 - CAIXA" -> "AF 1");
// sem sigla no mapa oficial, o próprio nome ("LABDES", "MUSEU DO SEMIÁRIDO").
function roofSigla(official) {
  if (!official) return null;
  const nomes = [...new Set(official.map((e) => String(e.nome || '').trim()).filter(Boolean))];
  const siglas = [...new Set(nomes.map((n) => n.split(' - ')[0].trim()))]
    .filter((s) => /^[A-Z]{1,5}( ?\d{1,2})?$/.test(s));
  if (siglas.length) return { text: siglas.join(' / '), isSigla: true };
  if (!nomes.length) return null;
  const nome = nomes[0].split(' - ')[0].replace(/\s*\(.*?\)\s*/g, ' ').trim();
  return nome ? { text: nome, isSigla: false } : null;
}

function createSiglaTexture(text) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `bold 92px ${UI_FONT}`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.height = 120;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(30, 41, 59, 1)';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = MAX_ANISO;
  return tex;
}

/**
 * Encaixa a sigla no telhado: testa os pontos mais afastados das bordas (centro "visual" do telhado,
 * que em prédios em L/U não é o centro do retângulo envolvente) nos dois eixos do prédio e fica com
 * o maior retângulo de texto que cabe inteiro, a `margin` m das bordas. null se não couber legível.
 */
const LABEL_MIN_H = 1.0;
function fitRoofLabel(pts, frame, aspect, maxH, margin) {
  const edgeDist = (x, z) => {
    let d = Infinity;
    for (let i = 0; i < pts.length; i++) d = Math.min(d, distToSegment(x, z, pts[i], pts[(i + 1) % pts.length]));
    return d;
  };
  const inside = (x, z) => pointInRing(x, z, pts) && edgeDist(x, z) >= margin;

  // candidatos: grade sobre o prédio, ordenada pela distância às bordas
  const step = Math.max(0.5, Math.min(frame.long, frame.short) / 10);
  const cands = [];
  for (let u = -frame.long / 2; u <= frame.long / 2; u += step) {
    for (let v = -frame.short / 2; v <= frame.short / 2; v += step) {
      const x = frame.cx + u * frame.ux + v * frame.vx;
      const z = frame.cz + u * frame.uz + v * frame.vz;
      if (pointInRing(x, z, pts)) cands.push({ x, z, d: edgeDist(x, z) });
    }
  }
  cands.sort((a, b) => b.d - a.d);

  // retângulo (texto ao longo de a) cabe? amostra o contorno dele
  const fits = (c, ax, az, h) => {
    const hw = (h * aspect) / 2;
    const hh = h / 2;
    const N = 10;
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * 2 - 1;
      const probes = [[t * hw, -hh], [t * hw, hh], [-hw, t * hh], [hw, t * hh]];
      for (const [pu, pv] of probes) {
        if (!inside(c.x + pu * ax - pv * az, c.z + pu * az + pv * ax)) return false;
      }
    }
    return true;
  };

  let best = null;
  const axes = [[frame.ux, frame.uz, 1], [frame.vx, frame.vz, 0.8]]; // texto ao longo do lado comprido é preferido
  for (const [ax, az, pref] of axes) {
    for (const c of cands.slice(0, 10)) {
      if (!fits(c, ax, az, LABEL_MIN_H)) continue;
      let lo = LABEL_MIN_H;
      let hi = maxH;
      if (fits(c, ax, az, hi)) lo = hi;
      else {
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2;
          if (fits(c, ax, az, mid)) lo = mid;
          else hi = mid;
        }
      }
      // altura "útil" um pouco abaixo do máximo, para o texto não encostar na borda
      const h = lo * 0.92;
      if (!best || h * pref > best.score) best = { x: c.x, z: c.z, ax, az, h, w: h * aspect, score: h * pref };
    }
  }
  return best;
}

/**
 * Detalhes de um prédio: platibanda (filha da malha, usa o mesmo material), contorno, sigla pintada
 * no telhado e pedidos de volumes técnicos/calçada que finishBuildingDressing junta em poucas malhas.
 */
function addBuildingDressing(mesh, ringXZ, height, dress) {
  const pts = cleanRing(ringXZ);
  if (pts.length < 3) return;
  const frame = footprintFrame(pts);
  const toShape = (r) => r.map((p) => new THREE.Vector2(p.x, -p.z));

  // Calçada ao redor da base (tira o aspecto de prédio "colado" no gramado)
  const apron = new THREE.ShapeGeometry(new THREE.Shape(toShape(offsetRing(pts, -APRON_W))));
  apron.rotateX(-Math.PI / 2);
  apron.translate(0, 0.1, 0);
  dress.aprons.push(apron);

  // Platibanda: borda elevada com o miolo do telhado rebaixado
  let parapet = false;
  if (frame.short >= 5 && height >= 3) {
    const inner = offsetRing(pts, PARAPET_T);
    const ratio = ringSignedArea(inner) / ringSignedArea(pts);
    if (ratio > 0.3 && inner.every((p) => pointInRing(p.x, p.z, pts))) {
      const shape = new THREE.Shape(toShape(pts));
      shape.holes.push(new THREE.Path(toShape(inner)));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: PARAPET_H, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, height, 0);
      geo.setAttribute('aFacade', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
      const pm = new THREE.Mesh(geo, mesh.material);
      pm.castShadow = true;
      pm.receiveShadow = true;
      mesh.add(pm);
      mesh.userData.parapet = pm;
      parapet = true;
    }
  }

  // Contorno suave (com platibanda, a aresta do topo sobe junto)
  const edgeGeo = new THREE.EdgesGeometry(mesh.geometry, 25);
  if (parapet) {
    const ep = edgeGeo.attributes.position;
    for (let i = 0; i < ep.count; i++) if (Math.abs(ep.getY(i) - height) < 1e-3) ep.setY(i, height + PARAPET_H);
  }
  mesh.add(new THREE.LineSegments(edgeGeo, matEdge));

  // Sigla pintada no telhado: no ponto mais "interno" do telhado, do maior tamanho que caiba inteiro
  let fit = null;
  const sigla = roofSigla(mesh.userData.official);
  if (sigla) {
    const tex = createSiglaTexture(sigla.text);
    const aspect = tex.image.width / tex.image.height;
    // nomes por extenso ficam menores que as siglas
    fit = fitRoofLabel(pts, frame, aspect, sigla.isSigla ? 6 : 3.2, (parapet ? PARAPET_T : 0) + 0.5);
    if (fit) {
      const mat = new THREE.MeshStandardMaterial({
        map: tex, transparent: true, depthWrite: false, roughness: 1, opacity: 0,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
      });
      const label = new THREE.Mesh(new THREE.PlaneGeometry(fit.w, fit.h), mat);
      // texto da esquerda para a direita para quem olha do sul (vista inicial)
      let rx = fit.ax;
      let rz = fit.az;
      if (rx < -1e-3 || (Math.abs(rx) <= 1e-3 && rz > 0)) {
        rx = -rx;
        rz = -rz;
      }
      // deita o plano (X) e depois gira em torno do eixo vertical (Y); updateRoofLabels vira 180°
      // quando a câmera está do outro lado, para o texto nunca ficar de cabeça para baixo
      label.userData.yaw = Math.atan2(-rz, rx);
      label.rotation.set(-Math.PI / 2, label.userData.yaw, 0, 'YXZ');
      label.position.set(fit.x, height + 0.04, fit.z);
      label.visible = false;
      label.renderOrder = 2;
      campusGroup.add(label);
      roofLabels.push(label);
    } else {
      tex.dispose();
    }
  }

  // Volumes técnicos no telhado (casas de máquinas, caixas d'água, condensadoras)
  if (frame.area < 250 || height < 4) return;
  const rand = dress.rand;
  const count = Math.min(7, Math.floor(frame.area / 200));
  const kinds = [
    { key: 'machine', w: 3.2, d: 2.6, p: 0.25 },
    { key: 'tank', w: 2.4, d: 2.4, p: 0.25 },
    { key: 'ac', w: 1.3, d: 0.9, p: 0.5 }
  ];
  for (let n = 0; n < count; n++) {
    const r = rand();
    const kind = r < kinds[0].p ? kinds[0] : r < kinds[0].p + kinds[1].p ? kinds[1] : kinds[2];
    const margin = Math.hypot(kind.w, kind.d) / 2 + PARAPET_T + 0.6;
    for (let attempt = 0; attempt < 15; attempt++) {
      const u = (rand() - 0.5) * frame.long;
      const v = (rand() - 0.5) * frame.short;
      const x = frame.cx + u * frame.ux + v * frame.vx;
      const z = frame.cz + u * frame.uz + v * frame.vz;
      if (fit) {
        // não cobre a sigla
        const du = (x - fit.x) * fit.ax + (z - fit.z) * fit.az;
        const dv = -(x - fit.x) * fit.az + (z - fit.z) * fit.ax;
        if (Math.abs(du) < fit.w / 2 + margin && Math.abs(dv) < fit.h / 2 + margin) continue;
      }
      if (!pointInRing(x, z, pts)) continue;
      let ok = true;
      for (let i = 0; i < pts.length && ok; i++) if (distToSegment(x, z, pts[i], pts[(i + 1) % pts.length]) < margin) ok = false;
      if (ok && dress.roofItems.some((it) => Math.hypot(it.x - x, it.z - z) < margin + 1.5)) ok = false;
      if (!ok) continue;
      dress.roofItems.push({ key: kind.key, x, z, y: height, rot: -Math.atan2(frame.uz, frame.ux) });
      break;
    }
  }
}

const matRoofTank = new THREE.MeshStandardMaterial({ color: 0x7f97ad, roughness: 0.6, metalness: 0.05 });

// Junta os volumes de telhado em InstancedMesh e as calçadas numa malha só
function finishBuildingDressing(dress) {
  const geos = {
    machine: new THREE.BoxGeometry(3.2, 2.4, 2.6).translate(0, 1.2, 0),
    tank: new THREE.CylinderGeometry(1.1, 1.1, 1.7, 14).translate(0, 0.85, 0),
    ac: new THREE.BoxGeometry(1.3, 1.0, 0.9).translate(0, 0.5, 0)
  };
  const mats = { machine: matRoofDetail, tank: matRoofTank, ac: matRoofDetail };
  const dummy = new THREE.Object3D();
  for (const key of Object.keys(geos)) {
    const items = dress.roofItems.filter((it) => it.key === key);
    if (!items.length) continue;
    const inst = new THREE.InstancedMesh(geos[key], mats[key], items.length);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rot, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    campusGroup.add(inst);
  }
  if (dress.aprons.length) {
    const merged = mergeGeometries(dress.aprons, false);
    dress.aprons.forEach((g) => g.dispose());
    if (merged) {
      const apronMesh = new THREE.Mesh(merged, matApron);
      apronMesh.receiveShadow = true;
      campusGroup.add(apronMesh);
    }
  }
}

// Troca o material do prédio (e da platibanda, que acompanha a cor)
function paintBuilding(mesh, mat) {
  mesh.material = mat;
  if (mesh.userData.parapet) mesh.userData.parapet.material = mat;
}

// Siglas aparecem ao aproximar a câmera e giram para ficar legíveis de qualquer lado
const camRight = new THREE.Vector3();
function updateRoofLabels() {
  camRight.setFromMatrixColumn(camera.matrixWorld, 0);
  for (const label of roofLabels) {
    const d = camera.position.distanceTo(label.position);
    const o = 1 - THREE.MathUtils.smoothstep(d, LABEL_FADE.near, LABEL_FADE.far);
    label.visible = o > 0.01;
    label.material.opacity = o * 0.85;
    if (!label.visible) continue;
    // direção "direita" do texto com o giro base: (cos yaw, 0, -sin yaw)
    const yaw = label.userData.yaw;
    const facing = Math.cos(yaw) * camRight.x - Math.sin(yaw) * camRight.z;
    label.rotation.y = facing >= 0 ? yaw : yaw + Math.PI;
  }
}

function clearCampus() {
  scene.remove(campusGroup);
  campusGroup.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.isInstancedMesh) obj.dispose();
  });
  // Etiquetas e marcadores têm textura e material próprios; os demais materiais são compartilhados
  for (const o of [...roofLabels, ...obraMarkers]) {
    o.material.map.dispose();
    o.material.dispose();
  }
  for (const m of obraMarkers) {
    m.userData.stem.material.dispose();
    m.userData.ring.material.dispose();
  }
  obraMarkers.length = 0;
  for (const o of obras) o.meshes = [];
  campusGroup = new THREE.Group();
  scene.add(campusGroup);
  buildingMeshes = [];
  roofLabels = [];
  hoveredMesh = null;
  selectedMesh = null;
  hideInfoCard();
  document.getElementById('obras-filters').replaceChildren();
  document.getElementById('obras-list').replaceChildren(el('p', null, 'Carregando obras...'));
}

// Pórtico da entrada principal da Sede, na posição real, sobre o eixo da avenida de entrada
function addEntranceGate({ x: gateX, z: gateZ }) {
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
  // UV em ladrilhos (repeat = 1 no material compartilhado com as ruas de paralelepípedo)
  const plazaUv = plazaGeo.attributes.uv;
  for (let i = 0; i < plazaUv.count; i++) plazaUv.setXY(i, (plazaUv.getX(i) * 36) / COBBLE_TILE, (plazaUv.getY(i) * 26) / COBBLE_TILE);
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

/** O ponto está a menos de r metros da portaria do campus aberto? (false se o campus não tem portaria 3D) */
function nearGate(x, z, r) {
  const p = CAMPUSES[currentCampusKey].portaria;
  return Boolean(p) && Math.hypot(x - p.x, z - p.z) < r;
}

// --- Grade de ferro em volta de cada terreno do campus ---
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

function addCampusFence(ring, geojson, center) {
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
    if (nearGate(x, z, FENCE.portariaGap)) return true;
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
 * ctx: { campusRings, buildingGrid, roadGrid, fenceGrid, buildingRings, blockRings,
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
    if (nearGate(x, z, 22)) return true;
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
          if (ctx.campusRings.some((r) => pointInRing(x, z, r)) && !blocked(x, z)) addTree(x, z);
        }
      }
    }
  }
  // 5. Árvores soltas pelo terreno do campus
  for (const ring of ctx.campusRings) {
    scatter(ring, 19, 0.38, (x, z) => {
      for (const r of ctx.woodRings) if (pointInRing(x, z, r)) return;
      if (!blocked(x, z, 3)) addTree(x, z);
    });
  }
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

/** Monta a cena do campus. Retorna false se outro campus foi aberto durante o carregamento. */
async function loadCampus(campusKey) {
  const sequence = ++loadSequence;
  const cfg = CAMPUSES[campusKey];
  document.getElementById('stats').textContent = 'Carregando mapa...';
  clearCampus();
  currentCampusKey = campusKey;

  try {
    const [res, info] = await Promise.all([fetch(cfg.file), loadOfficialNames(cfg)]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const geojson = await res.json();
    if (sequence !== loadSequence) return false;
    geojson.features.push(...info.extras);

    const toXZ = ([lon, lat]) => {
      const [x, z] = project(lon, lat, cfg.center);
      return { x, z };
    };
    // Dados coletados na 1ª passada para recortes de meio-fio e vegetação
    const veg = {
      campusRings: [],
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
    const dress = { roofItems: [], aprons: [], rand: mulberry32(20261218) };

    // Foco no campus: só entram prédios dentro do limite da UFCG; vias e áreas só no campus
    // ou numa faixa de contexto ao redor dele.
    const campusRings = geojson.features
      .filter((f) => cfg.limites.includes(f.id))
      .map((f) => f.geometry.coordinates[0].map(toXZ));
    veg.campusRings = campusRings;
    const boundaryGrid = new SegmentGrid(40);
    const roadContext = cfg.faixaVias ?? ROAD_CONTEXT;
    const gridBuffer = Math.max(CONTEXT_BUFFER, roadContext);
    for (const ring of campusRings) {
      for (let k = 0; k < ring.length - 1; k++) {
        boundaryGrid.add(ring[k], ring[k + 1], gridBuffer);
        veg.fenceGrid.add(ring[k], ring[k + 1], 0);
      }
    }
    const inCampus = (x, z) => !campusRings.length || campusRings.some((r) => pointInRing(x, z, r));
    // buf <= gridBuffer (a grade foi montada com esse raio)
    const nearCampus = (x, z, buf) => inCampus(x, z) || boundaryGrid.hits(x, z, buf - gridBuffer);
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
        if (nearCampus(p.x, p.z, roadContext)) cur.push(p);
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
      if (info.removidos.has(feature.id)) continue; // não entra no mapa (arquivo de ajustes)

      // 1. Prédios (ExtrudeGeometry com fachadas reais da UFCG)
      if (props.building && geom.type === 'Polygon') {
        const ring = geom.coordinates[0];
        if (!ring || ring.length < 4) continue;

        const bc = ringCenter(ring.map(toXZ));
        if (!inCampus(bc.x, bc.z)) continue; // prédios fora da UFCG não entram

        const shape = createPolygonShape(ring, cfg.center);
        const facadeEntry = USE_FACADE_TEXTURES ? findFacadeEntry(feature) : null;
        const height = info.alturas[feature.id] > 0
          ? info.alturas[feature.id]
          : facadeEntry && facadeEntry.altura > 0 ? facadeEntry.altura : estimateHeight(props);
        const official = info.nomes[feature.id] || null;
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
        // Dados do shader das paredes: u (módulos de 4 m) e altura do prédio
        const uvAttr = extrudeGeo.attributes.uv;
        const facadeData = new Float32Array(uvAttr.count * 3);
        for (let k = 0; k < uvAttr.count; k++) {
          facadeData[k * 3] = uvAttr.getX(k);
          facadeData[k * 3 + 2] = height;
        }
        extrudeGeo.setAttribute('aFacade', new THREE.Float32BufferAttribute(facadeData, 3));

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
          name: official ? officialDisplayName(official) : 'Edificação sem identificação no mapa oficial'
        };

        campusGroup.add(mesh);
        buildingMeshes.push(mesh);

        const bRing = ring.map(toXZ);
        addBuildingDressing(mesh, bRing, height, dress); // platibanda, contorno, sigla, telhado, calçada
        veg.buildingRings.push(bRing);
        for (let k = 0; k < bRing.length - 1; k++) veg.buildingGrid.add(bRing[k], bRing[k + 1], 0);

        continue;
      }

      // 2. Áreas no solo (campus, áreas verdes, estacionamentos, quadras)
      if (geom.type === 'Polygon') {
        const ring = geom.coordinates[0];
        if (!ring || ring.length < 4) continue;

        const xzRing = ring.map(toXZ);
        // Outros terrenos universitários (ex.: UEPB) e áreas longe do campus não entram
        const isLimit = cfg.limites.includes(feature.id);
        if (props.amenity === 'university' && !isLimit) continue;
        const ac = ringCenter(xzRing);
        // O que está no arquivo de ajustes foi escolhido à mão: entra mesmo fora da faixa de contexto
        if (!isLimit && !info.extras.includes(feature) && !nearCampus(ac.x, ac.z, AREA_CONTEXT)) continue;
        if (props.natural === 'water' || props.water || props.amenity === 'parking' || props.leisure === 'pitch' ||
            props.leisure === 'track' || props.sport || props['area:highway'] || props.natural === 'bare_ground') veg.blockRings.push(xzRing);
        else if (props.natural === 'wood') veg.woodRings.push(xzRing);
        else if (props.natural === 'scrub') veg.scrubRings.push(xzRing);
        else if (['park', 'garden'].includes(props.leisure) || props.landuse === 'grass') veg.parkRings.push(xzRing);

        const area = pickAreaMaterial(props);
        if (area) {
          const shape = createPolygonShape(ring, cfg.center);
          const geo = new THREE.ShapeGeometry(shape); // UV em metros
          if (area.tile) {
            const uv = geo.attributes.uv;
            const inv = 1 / area.tile;
            for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * inv, uv.getY(k) * inv);
          }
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

    // 3. Vias em 3D: paralelepípedos da universidade, calçadas e avenidas externas (mescladas por material)
    const roadBatches = { byMat: new Map(), curbs: [] };
    for (const road of roadDefs) {
      const { pts, width } = road;
      const curbKeep = (x, z) =>
        !veg.roadGrid.hits(x, z, -0.2, road.id) && !nearGate(x, z, 19);
      if (road.isFoot) {
        addRoadRibbon(pts, width, 0.11, matSidewalk, SIDEWALK_TILE, false, false, true, null, roadBatches);
      } else if (road.isMainAsphalt) {
        addRoadRibbon(pts, width, 0.16, matAsphaltRoad, ASPHALT_TILE, false, false, true, null, roadBatches);
        addRoadRibbon(pts, width, 0.165, matRoadMarkings, 9.0, false, true, false, null, roadBatches); // faixas pintadas
      } else if (road.isCampusCobble) {
        // Ruas internas da UFCG: paralelepípedos com meio-fio amarelo característico
        addRoadRibbon(pts, width, 0.15, matCobbleRoad, COBBLE_TILE, road.hasCurb, false, true, curbKeep, roadBatches);
      } else {
        // Ruas residenciais do entorno (paralelepípedo sem meio-fio amarelo)
        addRoadRibbon(pts, width, 0.14, matCobbleRoad, COBBLE_TILE, false, false, true, null, roadBatches);
      }
    }
    finishRoadBatches(roadBatches);

    finishBuildingDressing(dress);
    if (campusRings.length) addVegetation(veg);
    if (cfg.portaria) addEntranceGate(cfg.portaria);
    for (const ring of campusRings) addCampusFence(ring, geojson, cfg.center);

    document.getElementById('stats').textContent = '';
    if (campusRings.length) fitViewToCampus(campusRings.flat());
    setOverviewCamera();
    renderer.shadowMap.needsUpdate = true;
  } catch (err) {
    if (sequence !== loadSequence) return false;
    console.error(err);
    currentCampusKey = null; // tenta de novo na próxima vez que o campus for aberto
    document.getElementById('stats').replaceChildren(
      dsMessage('danger', 'Não foi possível carregar o mapa. Recarregue a página ou tente novamente em instantes.'));
  }
  return true;
}

// --- Enquadramento no campus ---
const CONTEXT_BUFFER = 60; // m ao redor do limite da UFCG (raio máximo de contexto)
const ROAD_CONTEXT = 45;   // vias de fora: só até esta distância do limite
const AREA_CONTEXT = 20;   // áreas de fora (estacionamentos, praças): só coladas no limite
const campusView = { cx: 0, cz: 0, r: 450, minX: -500, maxX: 500, minZ: -500, maxZ: 500 };

function fitViewToCampus(points) {
  const bb = ringBBox(points);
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

// --- Navegação: mover, zoom e gestos de toque ---
// Tudo é ancorado no chão: o ponto agarrado acompanha o cursor/dedo e o zoom vai para onde ele aponta.
const NAV = {
  dragStart: { mouse: 4, touch: 9 }, // px até o toque/clique virar arrasto
  boundsMargin: 60,     // m que o centro da câmera pode sair do campus
  minRaySlope: 0.12,    // raios mais rasantes que isso (perto do horizonte) não servem de âncora
  maxStepGain: 8,       // limita o passo do arrasto quando o ponto agarrado está muito longe
  glideDecay: 5,        // 1/s: freio da inércia ao soltar
  maxGlide: 2.5,        // velocidade máxima da inércia (distâncias da câmera por segundo)
  zoomEase: 14,         // 1/s: suavização da roda
  orbitEase: 12,        // 1/s: suavização do giro com dois dedos
  keySpeed: 0.8,        // velocidade do teclado (distâncias da câmera por segundo)
  twistStart: 0.12      // rad: torção mínima dos dedos para começar a girar durante a pinça
};
const NAV_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0]
};
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const navPointers = new Map(); // pointerId -> { x, y (atual), px, py (último quadro), sx, sy (início) }
const navKeys = new Set();
const navGlide = new THREE.Vector3(); // m/s sobre o chão
const navOrbit = { theta: 0, phi: 0 }; // giro pendente (rad)
const navZoom = { log: 0, x: 0, y: 0 }; // zoom pendente (ln da escala) e o ponto da tela que o ancora
let navDragging = false;
let navGesture = null; // dois dedos: 'pinch' (zoom + torção + mover) ou 'orbit' (girar/inclinar)
let navTwist = 0;

/** Ponto do chão (y = 0) sob um pixel da tela, ou null perto do/acima do horizonte. */
function groundAt(x, y) {
  const ray = new THREE.Vector3((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1, 0.5)
    .unproject(camera).sub(camera.position).normalize();
  if (ray.y > -NAV.minRaySlope) return null;
  return ray.multiplyScalar(-camera.position.y / ray.y).add(camera.position);
}

/** Desloca câmera e alvo juntos, então ângulo e distância não mudam. */
function shiftView(v) {
  camera.position.add(v);
  controls.target.add(v);
}

/** Ponto mais próximo de p dentro da área em que o centro da câmera pode ficar. */
function clampToCampus(p) {
  const m = NAV.boundsMargin;
  return new THREE.Vector3(
    THREE.MathUtils.clamp(p.x, campusView.minX - m, campusView.maxX + m),
    THREE.MathUtils.clamp(p.y, 0, 40),
    THREE.MathUtils.clamp(p.z, campusView.minZ - m, campusView.maxZ + m)
  );
}

/** Após focar um prédio o alvo fica no meio dele; leva-o ao chão pela linha de visão (a imagem não muda). */
function dropTargetToGround() {
  if (controls.target.y < 0.01) return;
  const p = groundAt(window.innerWidth / 2, window.innerHeight / 2);
  if (!p || p.distanceTo(camera.position) > controls.maxDistance) return;
  p.y = 0;
  if (clampToCampus(p).equals(p)) controls.target.copy(p);
}

/** Move a câmera no plano: right/forward em metros, relativos a para onde ela aponta. */
function planarVector(right, forward) {
  const r = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  return new THREE.Vector3().crossVectors(Y_AXIS, r).normalize().multiplyScalar(forward).addScaledVector(r, right);
}

/** Move o mapa como se o chão fosse puxado do pixel (x0, y0) até (x1, y1). Retorna o passo em metros. */
function dragGround(x0, y0, x1, y1) {
  const step = new THREE.Vector3();
  if (x0 === x1 && y0 === y1) return step;
  const dist = controls.getDistance();
  const mPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / window.innerHeight;
  const from = groundAt(x0, y0);
  const to = groundAt(x1, y1);
  if (from && to) {
    step.subVectors(from, to).clampLength(0, Math.hypot(x1 - x0, y1 - y0) * mPerPx * NAV.maxStepGain);
  } else {
    // Agarrou perto do horizonte: passo proporcional aos pixels, na escala do centro da tela
    const sinPitch = (camera.position.y - controls.target.y) / dist;
    step.copy(planarVector(-(x1 - x0) * mPerPx, ((y1 - y0) * mPerPx) / Math.max(sinPitch, 0.35)));
  }
  shiftView(step);
  return step;
}

/** Aproxima (scale < 1) ou afasta mantendo fixo na tela o chão sob (x, y). False se já está no limite. */
function zoomAt(x, y, scale) {
  const dist = controls.getDistance();
  const s = THREE.MathUtils.clamp(dist * scale, controls.minDistance, controls.maxDistance) / dist;
  if (Math.abs(s - 1) < 1e-6) return false;
  const anchor = groundAt(x, y) || controls.target.clone();
  camera.position.sub(anchor).multiplyScalar(s).add(anchor);
  controls.target.sub(anchor).multiplyScalar(s).add(anchor);
  return true;
}

/** Gira a vista em torno do eixo vertical que passa pelo chão sob (x, y). */
function twistAt(x, y, angle) {
  const anchor = groundAt(x, y) || controls.target.clone();
  camera.position.sub(anchor).applyAxisAngle(Y_AXIS, angle).add(anchor);
  controls.target.sub(anchor).applyAxisAngle(Y_AXIS, angle).add(anchor);
}

/** Aplica já a pose à matriz da câmera, para o próximo cálculo do mesmo quadro partir dela. */
function syncNavCamera() {
  camera.lookAt(controls.target);
  camera.updateMatrixWorld();
}

function stopNavMotion() {
  navGlide.set(0, 0, 0);
  navZoom.log = 0;
  navOrbit.theta = navOrbit.phi = 0;
}

function commitNavPointer(p) {
  p.px = p.x;
  p.py = p.y;
}

// Ao entrar/sair um dedo, o gesto recomeça das posições atuais (sem salto)
function restartNavGesture() {
  navGesture = null;
  navTwist = 0;
  for (const p of navPointers.values()) {
    p.sx = p.x;
    p.sy = p.y;
    commitNavPointer(p);
  }
}

function navPointerDown(e) {
  // No mouse, os outros botões e Ctrl/Shift + arrastar são giro (OrbitControls)
  const touch = e.pointerType === 'touch';
  if (!touch && (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey)) return;
  navPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, threshold: NAV.dragStart[touch ? 'touch' : 'mouse'] });
  navDragging = navPointers.size > 1;
  restartNavGesture();
}

function navPointerMove(e) {
  const p = navPointers.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX;
  p.y = e.clientY;
  if (!navDragging && Math.hypot(p.x - p.sx, p.y - p.sy) > p.threshold) {
    navDragging = true;
    restartNavGesture(); // começa daqui, sem o tranco do limiar
  }
}

function navPointerUp(e, keepGlide) {
  if (!navPointers.delete(e.pointerId)) return;
  restartNavGesture();
  if (!keepGlide) navGlide.set(0, 0, 0);
}

function twoFingerStep(a, b) {
  if (!navGesture) {
    // Decide o gesto pelos primeiros pixels e o mantém até um dedo sair
    const ax = a.x - a.sx, ay = a.y - a.sy, bx = b.x - b.sx, by = b.y - b.sy;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const longest = Math.max(la, lb);
    const dot = ax * bx + ay * by;
    if (longest < 8) return;
    if (Math.min(la, lb) > 0.4 * longest && dot > 0.7 * la * lb) navGesture = 'orbit'; // dedos lado a lado
    else if (longest > 16 || dot < 0) navGesture = 'pinch';
    else return;
    commitNavPointer(a);
    commitNavPointer(b);
    return;
  }
  const x0 = (a.px + b.px) / 2, y0 = (a.py + b.py) / 2;
  const x1 = (a.x + b.x) / 2, y1 = (a.y + b.y) / 2;
  if (navGesture === 'orbit') {
    const k = (2 * Math.PI) / window.innerHeight; // mesma sensibilidade do giro com o mouse
    navOrbit.theta -= (x1 - x0) * k;
    navOrbit.phi -= (y1 - y0) * k;
  } else {
    const d0 = Math.hypot(b.px - a.px, b.py - a.py);
    const d1 = Math.hypot(b.x - a.x, b.y - a.y);
    if (d0 > 1 && d1 > 1) zoomAt(x0, y0, d0 / d1);
    let twist = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(b.py - a.py, b.px - a.px);
    twist = Math.atan2(Math.sin(twist), Math.cos(twist));
    // Pequenas torções involuntárias durante a pinça não giram o mapa
    if (Math.abs(navTwist) < NAV.twistStart) navTwist += twist;
    else twistAt(x0, y0, twist);
    syncNavCamera();
    dragGround(x0, y0, x1, y1);
  }
  commitNavPointer(a);
  commitNavPointer(b);
}

function applyNavOrbit(dt) {
  if (Math.abs(navOrbit.theta) + Math.abs(navOrbit.phi) < 1e-5) {
    navOrbit.theta = navOrbit.phi = 0;
    return;
  }
  const k = 1 - Math.exp(-dt * NAV.orbitEase);
  const offset = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  offset.theta += navOrbit.theta * k;
  offset.phi = THREE.MathUtils.clamp(offset.phi + navOrbit.phi * k, 0.01, controls.maxPolarAngle);
  camera.position.setFromSpherical(offset).add(controls.target);
  navOrbit.theta *= 1 - k;
  navOrbit.phi *= 1 - k;
}

/** Um passo de navegação por quadro (dt em segundos). */
function updateNavigation(dt) {
  const fingers = [...navPointers.values()];
  const dragging = navDragging && fingers.length > 0;
  if (!dragging && !navKeys.size && !navZoom.log && !navOrbit.theta && !navOrbit.phi && !navGlide.lengthSq()) return;
  syncNavCamera();
  dropTargetToGround();
  const dist = controls.getDistance();

  if (dragging) {
    if (fingers.length === 1) {
      const p = fingers[0];
      const velocity = dragGround(p.px, p.py, p.x, p.y).divideScalar(dt);
      commitNavPointer(p);
      // Velocidade suavizada: se o dedo parar antes de soltar, o mapa também para
      navGlide.lerp(velocity, 1 - Math.exp(-dt * 25)).clampLength(0, dist * NAV.maxGlide);
    } else if (fingers.length === 2) {
      twoFingerStep(fingers[0], fingers[1]);
    }
  } else {
    if (navKeys.size) {
      let right = 0, forward = 0;
      for (const code of navKeys) {
        right += NAV_KEYS[code][0];
        forward += NAV_KEYS[code][1];
      }
      const velocity = planarVector(right, forward).normalize().multiplyScalar(dist * NAV.keySpeed);
      navGlide.lerp(velocity, 1 - Math.exp(-dt * 10));
    } else {
      navGlide.multiplyScalar(Math.exp(-dt * NAV.glideDecay));
      if (navGlide.length() < dist * 0.004) navGlide.set(0, 0, 0);
    }
    shiftView(navGlide.clone().multiplyScalar(dt));
  }

  if (navZoom.log) {
    syncNavCamera();
    const part = Math.abs(navZoom.log) < 0.002 ? navZoom.log : navZoom.log * (1 - Math.exp(-dt * NAV.zoomEase));
    navZoom.log = zoomAt(navZoom.x, navZoom.y, Math.exp(part)) ? navZoom.log - part : 0;
  }
  applyNavOrbit(dt);
  shiftView(clampToCampus(controls.target).sub(controls.target));
}

function zoomByWheel(e) {
  e.preventDefault();
  cameraTargetAnim = null;
  const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
  // ctrlKey = pinça no trackpad (deltas pequenos)
  const amount = THREE.MathUtils.clamp(px * (e.ctrlKey ? 0.01 : 0.0016), -0.35, 0.35);
  if (amount * navZoom.log < 0) navZoom.log = 0; // inverteu o sentido: responde na hora
  navZoom.log = THREE.MathUtils.clamp(navZoom.log + amount, -1.5, 1.5);
  navZoom.x = e.clientX;
  navZoom.y = e.clientY;
}
renderer.domElement.addEventListener('wheel', zoomByWheel, { passive: false });

// O cartão do bloco pode abrir embaixo do cursor logo após o clique no mapa. Enquanto o mouse não
// se mexer, a roda continua sendo do mapa; senão a câmera pareceria presa no zoom do prédio.
const wheelOwner = { map: false, x: NaN, y: NaN };
function trackWheelOwner(e) {
  // O navegador pode reemitir o movimento quando a página muda sob um cursor parado
  if (e.type === 'pointermove' && e.clientX === wheelOwner.x && e.clientY === wheelOwner.y) return;
  wheelOwner.map = e.target === renderer.domElement;
  wheelOwner.x = e.clientX;
  wheelOwner.y = e.clientY;
}
window.addEventListener('pointermove', trackWheelOwner, { passive: true });
window.addEventListener('pointerdown', trackWheelOwner, { passive: true });

/** Há conteúdo rolável entre o elemento e o painel que o contém? */
function hasScrollableContent(el, panel) {
  for (; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    if (el === panel) return false;
  }
  return false;
}

// Sobre os painéis, a roda rola a lista se houver o que rolar; caso contrário, dá zoom no mapa
for (const panel of document.querySelectorAll('.hud-panel')) {
  panel.addEventListener('wheel', (e) => {
    if (wheelOwner.map || !hasScrollableContent(e.target, panel)) zoomByWheel(e);
  }, { passive: false });
}

window.addEventListener('keydown', (e) => {
  if (!mapVisible || !NAV_KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey || lbState) return;
  if (e.target.closest?.('input, textarea, select, br-input, .sheet')) return;
  e.preventDefault();
  cameraTargetAnim = null;
  navKeys.add(e.code);
});
window.addEventListener('keyup', (e) => navKeys.delete(e.code));
window.addEventListener('blur', () => navKeys.clear());

function resetCamera() {
  const { pos, target } = overviewPose();
  animateCameraTo(pos, target);
}

// Visão geral do campus, sem animação (usada ao carregar)
function setOverviewCamera() {
  cameraTargetAnim = null;
  stopNavMotion();
  const { pos, target } = overviewPose();
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
}

function animateCameraTo(pos, target) {
  stopNavMotion();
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
    paintBuilding(selectedMesh, selectedMesh.userData.baseMat);
  }
  selectedMesh = mesh;
  if (!mesh) {
    hideInfoCard();
    return;
  }
  paintBuilding(mesh, matSelected);
  const { name, props } = mesh.userData;
  infoTitle.textContent = name;

  const lines = [];
  const official = mesh.userData.official;
  if (official) {
    const refs = official.filter((e) => e.setor).map((e) => `${SECTOR_LABEL[e.setor] || e.setor} · nº ${String(e.numero).padStart(2, '0')}`);
    if (refs.length) lines.push(`Mapa oficial: ${[...new Set(refs)].join(', ')}`);
  }
  if (props['building:levels']) lines.push(`Pavimentos: ${props['building:levels']}`);
  if (props['addr:street']) lines.push(`Endereço: ${props['addr:street']}`);
  const credits = mesh.userData.facadeCredits || [];
  if (credits.length) lines.push(`Fachada: foto de ${credits.join(', ')} — Wikimedia Commons`);
  infoMeta.textContent = lines.join('\n');
  renderObrasInCard(mesh);
  // "‹ Obras" só quando o bloco foi aberto pela lista de obras (mobile); seleções pelo mapa ou
  // pela busca não têm lista para onde voltar
  infoBackBtn.classList.toggle('hidden', !openedFromObrasList);
  openedFromObrasList = false;
  if (isMobileLayout()) {
    setObrasPanelOpen(false);
    infoCard.classList.remove('expanded');
  }
  infoCard.classList.remove('hidden');
  syncMobileSheetClasses();
}

// Volta do detalhe do bloco para a lista de obras, como estava (mesma rolagem e altura)
let openedFromObrasList = false;
let obrasListWasExpanded = false;
const infoBackBtn = document.getElementById('info-back');
infoBackBtn.addEventListener('click', () => {
  hideInfoCard();
  setObrasPanelOpen(true);
  obrasPanel.classList.toggle('expanded', obrasListWasExpanded);
  syncMobileSheetClasses();
});

function hideInfoCard() {
  infoCard.classList.add('hidden');
  infoCard.classList.remove('expanded');
  if (selectedMesh) {
    paintBuilding(selectedMesh, selectedMesh.userData.baseMat);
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
  'Paralisada': { color: token('--danger'), prio: 4 },
  'Em andamento': { color: token('--warning'), prio: 3 },
  'Planejada': { color: token('--info'), prio: 2 },
  'Concluída': { color: token('--success'), prio: 1 }
};
const STATUS_ORDER = ['Em andamento', 'Paralisada', 'Planejada', 'Concluída'];
let allObras = []; // todas as linhas da planilha
let obras = [];    // só as do campus aberto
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
function statusColor(st) { return (STATUS_INFO[st] || { color: token('--gray-60') }).color; }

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

/** Chave do campus a partir do nome usado na planilha (sem diferenciar maiúsculas e acentos). */
function campusFromSheet(v) {
  const norm = (t) => stripAccents(String(t ?? '').trim().toLowerCase());
  return Object.keys(CAMPUSES).find((k) => norm(CAMPUSES[k].planilha) === norm(v)) || null;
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
    campus: campusFromSheet(get('Campus')),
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
      allObras = (Array.isArray(payload?.rows) ? payload.rows : []).map(rowToObra).filter(Boolean);
      obrasLoadError = null;
      return;
    }

    // Fallback estático fora do Docker: carrega SheetJS sob demanda para ler ./dados/obras.xlsx
    const [res, XLSX] = await Promise.all([
      fetch(obrasUrl, { cache: 'no-store' }),
      import('xlsx')
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const wb = XLSX.read(await res.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[obrasSheetName] || wb.Sheets[wb.SheetNames[0]];
    allObras = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true }).map(rowToObra).filter(Boolean);
    obrasLoadError = null;
  } catch (err) {
    console.error('Não foi possível ler a planilha de obras:', err);
    allObras = [];
    obrasLoadError = err;
  }
}

function dominantStatus(list) {
  return list.reduce((best, o) => ((STATUS_INFO[o.status]?.prio || 0) > (STATUS_INFO[best]?.prio || 0) ? o.status : best), list[0].status);
}

// Bloco com obra: paredes bem saturadas na cor do status, leve brilho próprio e telhado tingido
function statusMaterial(status) {
  if (!statusMaterialCache.has(status)) {
    const c = new THREE.Color(statusColor(status));
    const wall = new THREE.Color(0xeeebe4).lerp(c, 0.78);
    const roof = new THREE.Color(0xb4b2ac).lerp(c, 0.45);
    statusMaterialCache.set(status, [
      new THREE.MeshStandardMaterial({ color: roof, roughness: 0.9 }),
      enhanceWallMaterial(new THREE.MeshStandardMaterial({ color: wall, roughness: 0.75, emissive: c, emissiveIntensity: 0.16 }))
    ]);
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
  ctx.fillStyle = token('--color');
  ctx.font = `600 34px ${UI_FONT}`;
  while (ctx.measureText(title).width > W - 90 && title.length > 4) title = `${title.slice(0, -2).trimEnd()}…`;
  ctx.fillText(title, 48, 58);
  ctx.font = `28px ${UI_FONT}`;
  ctx.fillStyle = token('--color');
  ctx.fillText(`${main.status} · ${main.pct}%`, 48, 100);
  // barra de progresso
  const bx = 330;
  const bw = W - bx - 40;
  roundRect(ctx, bx, 80, bw, 22, 11);
  ctx.fillStyle = token('--gray-10');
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
  const mat = new THREE.SpriteMaterial({ map: createObraLabelTexture(list, status), depthTest: false, toneMapped: false, fog: false, sizeAttenuation: false });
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

  // anel pulsante no telhado, onde a haste encosta
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.6, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: statusColor(status), transparent: true, opacity: 0.9, depthWrite: false })
  );
  ring.position.set(c.x, top + 0.08, c.z);
  ring.renderOrder = 3;
  campusGroup.add(ring);
  sprite.userData.ring = ring;
}

function applyObrasToMap(campusKey) {
  obras = allObras.filter((o) => o.campus === campusKey);
  obrasStatusFilter = null;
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
      if (m !== selectedMesh && m !== hoveredMesh) paintBuilding(m, m.userData.baseMat);
    }
    // balão no maior prédio do bloco
    const size = (m) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).lengthSq();
    const anchor = meshes.reduce((a, b) => (size(b) > size(a) ? b : a));
    addObraMarker(anchor, list, status);
  }
  renderObrasPanel();
  const statsEl = document.getElementById('stats');
  // Sem mapa, o aviso de erro fica no lugar das estatísticas
  if (!statsEl.querySelector('br-message')) statsEl.textContent = obrasLoadError ? '' : countObras(obras.length);
}

// --- Elementos de interface (DOM montado com textContent: dados da planilha nunca viram HTML) ---
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function statusPill(status) {
  const tag = ds('br-tag', { label: status, 'bg-color': statusColor(status), density: 'small' });
  // O amarelo de alerta pede texto escuro; os demais estados usam texto claro
  tag.className = status === 'Em andamento' ? 'status-tag texto-escuro' : 'status-tag';
  return tag;
}

function statusDot(status) {
  const dot = el('span', 'dot');
  dot.style.background = statusColor(status);
  return dot;
}

function progressBar(pct, status) {
  const wrap = el('div', 'progress');
  wrap.setAttribute('role', 'progressbar');
  wrap.setAttribute('aria-label', 'Execução da obra');
  wrap.setAttribute('aria-valuemin', '0');
  wrap.setAttribute('aria-valuemax', '100');
  wrap.setAttribute('aria-valuenow', String(pct));
  const bar = el('div', 'progress-bar');
  bar.style.width = `${pct}%`;
  bar.style.background = statusColor(status);
  wrap.append(bar);
  const row = el('div', 'progress-row');
  row.append(wrap, el('span', 'progress-pct', `${pct}%`));
  return row;
}

const countObras = (n) => (n === 0 ? 'Nenhuma obra cadastrada' : `${n} obra${n === 1 ? '' : 's'}`);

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
    const card = ds('br-card', { class: 'obra-card' });
    const header = ds('div', { slot: 'header' });
    const corpo = ds('div', { slot: 'content', class: 'obra-corpo' });
    const head = el('div', 'obra-head');
    head.append(statusPill(o.status));
    if (o.tipo) head.append(el('span', 'obra-tipo', o.tipo));
    header.append(head, el('h4', 'obra-servico', o.servico));
    corpo.append(progressBar(o.pct, o.status));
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
    corpo.append(dl);
    if (o.descricao) corpo.append(el('p', 'obra-desc', o.descricao));
    if (o.observacoes) corpo.append(el('p', 'obra-obs', o.observacoes));
    if (o.fotos.length) {
      const gal = el('div', 'obra-fotos');
      o.fotos.forEach((src, i) => {
        const img = el('img');
        img.src = src;
        img.alt = `${o.servico} — foto ${i + 1}`;
        img.loading = 'lazy';
        const btn = el('button', 'obra-foto');
        btn.type = 'button';
        btn.setAttribute('aria-label', `Ampliar foto ${i + 1} de ${o.fotos.length}: ${o.servico}`);
        btn.addEventListener('click', () => openLightbox(o, i));
        btn.append(img);
        gal.append(btn);
      });
      corpo.append(gal);
    }
    const rodape = ds('div', { slot: 'footer', class: 'obra-rodape' }, `${o.id}${o.atualizacao ? ` · atualizado em ${formatDate(o.atualizacao)}` : ''}`);
    card.append(header, corpo, rodape);
    box.append(card);
  }
}

function applyStatusFilter(status) {
  obrasStatusFilter = status;
  for (const m of obraMarkers) {
    const show = !status || m.userData.obras.some((o) => o.status === status);
    m.visible = show;
    m.userData.stem.visible = show;
    m.userData.ring.visible = show;
  }
  renderObrasList();
}

// Os filtros são criados uma vez só: recriá-los a cada escolha tiraria o foco do teclado
function renderObrasFilters() {
  const counts = {};
  for (const o of obras) counts[o.status] = (counts[o.status] || 0) + 1;
  const filtro = (label, status, n) => {
    const tag = ds('br-tag', {
      variant: 'selectable', name: 'filtro-status', value: status || 'todas', density: 'small',
      label: `${label} (${n})`, selected: obrasStatusFilter === status
    });
    tag.addEventListener('radioSelected', () => applyStatusFilter(status));
    return tag;
  };
  document.getElementById('obras-filters').replaceChildren(
    filtro('Todas', null, obras.length),
    ...STATUS_ORDER.filter((st) => counts[st]).map((st) => filtro(st, st, counts[st]))
  );
}

/** Item de lista acionável (link em modo "event": o GovBR-DS reserva o modo botão para itens com estado). */
function actionItem(onActivate, ...children) {
  const item = ds('br-item', { href: '#mapa', 'navigation-mode': 'event', density: 'small' }, ...children);
  item.addEventListener('brNavigate', (e) => {
    e.preventDefault();
    onActivate();
  });
  return item;
}

function renderObrasList() {
  const listEl = document.getElementById('obras-list');
  const visible = obras
    .filter((o) => !obrasStatusFilter || o.status === obrasStatusFilter)
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || b.pct - a.pct);
  if (!visible.length) {
    listEl.replaceChildren(el('p', null, obrasLoadError ? 'Dados indisponíveis no momento.' : 'Nenhuma obra encontrada.'));
    return;
  }
  const list = ds('br-list', { divider: true, 'aria-label': 'Obras' });
  for (const o of visible) {
    const dot = statusDot(o.status);
    dot.slot = 'start';
    const txt = el('div', 'obra-li-text');
    const blocoNome = o.meshes.length ? officialDisplayName(o.meshes[0].userData.official) : `Bloco ${o.ref || '?'} não encontrado`;
    txt.append(el('div', 'obra-li-title', o.servico), el('div', 'obra-li-sub', `${o.status} · ${o.pct}% · ${blocoNome}`));
    if (!o.meshes.length) {
      list.append(ds('br-item', { density: 'small', class: 'sem-bloco' }, dot, txt));
      continue;
    }
    list.append(actionItem(() => {
      // no mobile, o detalhe do bloco ganha o botão "Obras" para voltar à lista
      openedFromObrasList = isMobileLayout();
      obrasListWasExpanded = obrasPanel.classList.contains('expanded');
      focusOnBuilding(o.meshes[0]);
    }, dot, txt));
  }
  listEl.replaceChildren(list);
}

function renderObrasPanel() {
  renderObrasFilters();
  renderObrasList();

  const avisos = [];
  if (obrasLoadError) avisos.push(dsMessage('danger', 'Não foi possível carregar os dados das obras. Tente novamente em instantes.'));
  // Erro de preenchimento da planilha: interessa à equipe, não ao público
  if (obrasNaoLocalizadas.length) {
    console.warn('Obras com setor/nº que não existe no mapa oficial:', obrasNaoLocalizadas.map((o) => o.id || o.servico).join(', '));
  }
  document.getElementById('obras-avisos').replaceChildren(...avisos);
  document.getElementById('obras-source').textContent = obrasLoadError ? '' : `Fonte: ${obrasSourceLabel}`;
  document.getElementById('btn-obras-label').textContent = obras.length ? `Ver obras (${obras.length})` : 'Ver obras';
}

const obrasPanel = document.getElementById('obras-panel');
const obrasToggleBtn = document.getElementById('obras-toggle');
const obrasToggleIcon = document.getElementById('obras-toggle-icon');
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

function syncObrasToggle() {
  const open = !obrasPanel.classList.contains('collapsed');
  const icon = isMobileLayout() ? 'times' : open ? 'chevron-up' : 'chevron-down';
  obrasToggleIcon.setAttribute('icon-name', `fa-solid:${icon}`);
  obrasToggleBtn.setAttribute('aria-label', open ? 'Recolher lista de obras' : 'Expandir lista de obras');
  obrasToggleBtn.setAttribute('aria-expanded', String(open));
}

function setObrasPanelOpen(open) {
  obrasPanel.classList.toggle('collapsed', !open);
  if (!open) obrasPanel.classList.remove('expanded');
  syncObrasToggle();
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
    if (e.target.closest('br-button')) return;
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

// Atalho de teclado "Ir para a lista de obras": no layout móvel o painel está recolhido, então abre antes
document.querySelector('br-skip-link').addEventListener('brSkipLinkNavigate', (e) => {
  if (e.detail.target !== '#obras-panel') return;
  setObrasPanelOpen(true);
  obrasPanel.focus();
});

// Mobile-first: #obras-panel começa recolhido no HTML; em desktop (desktopMq) abre por padrão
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
  for (const id of ['lb-prev', 'lb-next']) document.getElementById(id).classList.toggle('hidden', obra.fotos.length < 2);
  lightbox.show = true;
}
function stepLightbox(d) {
  if (!lbState) return;
  const n = lbState.obra.fotos.length;
  lbState.i = (lbState.i + d + n) % n;
  showLightboxPhoto();
}
const closeLightbox = () => { lightbox.show = false; lbState = null; };
lightbox.addEventListener('brModalClose', () => { lbState = null; });
document.getElementById('lb-prev').addEventListener('click', () => stepLightbox(-1));
document.getElementById('lb-next').addEventListener('click', () => stepLightbox(1));
// Clique no fundo escurecido (o alvo é o próprio <dialog>, fora da caixa dele)
lightbox.addEventListener('click', (e) => {
  const dialog = e.composedPath()[0];
  if (dialog.tagName !== 'DIALOG') return;
  const b = dialog.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) closeLightbox();
});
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
  // Arrastando a câmera: sem destaque de prédio (evita um raycast a cada movimento)
  if (e.buttons) {
    if (hoveredMesh && hoveredMesh !== selectedMesh) paintBuilding(hoveredMesh, hoveredMesh.userData.baseMat);
    hoveredMesh = null;
    tooltip.classList.add('hidden');
    renderer.domElement.style.cursor = 'grabbing';
    return;
  }

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;

  const picked = pickBuilding();
  const hits = picked ? [{ object: picked }] : [];

  if (hoveredMesh && hoveredMesh !== selectedMesh) {
    paintBuilding(hoveredMesh, hoveredMesh.userData.baseMat);
  }

  if (hits.length > 0) {
    hoveredMesh = hits[0].object;
    if (hoveredMesh !== selectedMesh) paintBuilding(hoveredMesh, matHighlight);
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
  stopNavMotion();
  navPointerDown(e);
  if (document.activeElement === searchInput || document.body.classList.contains('search-open')) {
    closeMobileSearch();
  }
});

renderer.domElement.addEventListener('pointermove', navPointerMove);

renderer.domElement.addEventListener('pointercancel', (e) => {
  navPointerUp(e, false);
  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) wasMultiTouch = false;
});

renderer.domElement.addEventListener('pointerup', (e) => {
  activePointers.delete(e.pointerId);
  const multi = wasMultiTouch;
  navPointerUp(e, !multi); // inércia só no arrasto com um dedo ou com o mouse
  if (e.pointerType === 'mouse') renderer.domElement.style.cursor = 'grab';
  if (activePointers.size === 0) wasMultiTouch = false;
  if (multi) return; // ignora fim de gesto com 2 dedos
  if (e.button !== 0) return; // botões direito e do meio só giram

  const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  const tapTolerance = NAV.dragStart[e.pointerType === 'touch' ? 'touch' : 'mouse'];
  if (navDragging || moved > tapTolerance) return; // ignorar arrasto de câmera

  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  const picked = pickBuilding();
  if (picked) focusOnBuilding(picked);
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

function closeMobileSearch() {
  document.body.classList.remove('search-open');
  searchBackdrop.classList.add('hidden');
  searchResults.classList.add('hidden');
  // O campo nativo fica no Shadow DOM do br-input
  searchInput.shadowRoot?.activeElement?.blur();
}

searchInput.addEventListener('focusin', () => {
  if (!isMobileLayout()) return;
  setObrasPanelOpen(false);
  hideInfoCard();
  document.body.classList.add('search-open');
  searchBackdrop.classList.remove('hidden');
});

searchBackdrop.addEventListener('click', closeMobileSearch);

searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMobileSearch();
});

// 'input' nativo: não dispara quando o app preenche o campo com o bloco escolhido
searchInput.addEventListener('input', () => {
  const q = (searchInput.value || '').trim().toLowerCase();
  searchResults.replaceChildren();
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
    searchResults.append(el('p', 'sem-resultado', 'Nenhum bloco encontrado. Confira o nome ou a sigla.'));
  } else {
    const list = ds('br-list', { divider: true, 'aria-label': 'Blocos encontrados' });
    for (const mesh of matches) {
      list.append(actionItem(() => {
        focusOnBuilding(mesh);
        searchInput.value = mesh.userData.name;
        closeMobileSearch();
      }, mesh.userData.name));
    }
    searchResults.append(list);
  }
  searchResults.classList.remove('hidden');
});

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  syncObrasToggle();
}

window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));

// --- Loop de renderização ---
let lastFrameTime = performance.now();
let rafId = null;

function scheduleFrame() {
  if (rafId === null && mapVisible && !document.hidden) {
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(animate);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  } else {
    scheduleFrame();
  }
});

function animate() {
  rafId = null;
  if (document.hidden || !mapVisible) return;
  rafId = requestAnimationFrame(animate);
  if (webglContextLost) return;

  const now = performance.now();
  const dt = THREE.MathUtils.clamp((now - lastFrameTime) / 1000, 0.001, 0.1);
  lastFrameTime = now;
  updateNavigation(dt);
  if (cameraTargetAnim) {
    const k = 1 - Math.exp(-dt * 5.2);
    camera.position.lerp(cameraTargetAnim.pos, k);
    controls.target.lerp(cameraTargetAnim.target, k);
    if (
      camera.position.distanceTo(cameraTargetAnim.pos) < 0.8 &&
      controls.target.distanceTo(cameraTargetAnim.target) < 0.8
    ) {
      cameraTargetAnim = null;
    }
  }
  controls.update();
  updateRoofLabels();
  const pulse = (now % 1600) / 1600;
  for (const m of obraMarkers) {
    const ring = m.userData.ring;
    if (!ring || !ring.visible) continue;
    ring.scale.setScalar(1 + pulse * 1.6);
    ring.material.opacity = 0.9 * (1 - pulse);
  }
  renderer.render(scene, camera);
}

// A Rawline precisa estar carregada antes de desenhar textos em canvas
const fontsReady = Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 28px Rawline`))).catch(() => {});
const dataReady = Promise.all([loadObras(), fontsReady, USE_FACADE_TEXTURES ? loadFacadeConfig() : null]).then(() => {
  // Erro de preenchimento da planilha: interessa à equipe, não ao público
  const semCampus = allObras.filter((o) => !o.campus);
  if (semCampus.length) {
    console.warn('Obras sem campus válido na planilha (não aparecem no site):', semCampus.map((o) => o.id || o.servico).join(', '));
  }
});

// --- Tela inicial e troca de campus ---
// O endereço manda na tela: sem parâmetro é a lista de campi; ?campus=ccbs abre o mapa daquele campus.
const homeEl = document.getElementById('inicio');
const homeTitle = document.getElementById('inicio-titulo');
const mapEl = document.getElementById('mapa');
const PAGE_TITLE = document.title;

function campusFromUrl() {
  const key = (new URLSearchParams(location.search).get('campus') || '').toLowerCase();
  return Object.hasOwn(CAMPUSES, key) ? key : null;
}

function goTo(campusKey) {
  history.pushState(null, '', campusKey ? `?campus=${campusKey}` : location.pathname);
  showScreen(true);
}

/** Resumo das obras de um campus para o cartão da tela inicial. */
function obrasSummary(campusKey) {
  const list = allObras.filter((o) => o.campus === campusKey);
  const box = el('div', 'campus-obras');
  box.append(el('p', 'campus-obras-total', countObras(list.length)));
  const ul = el('ul');
  for (const st of STATUS_ORDER) {
    const n = list.filter((o) => o.status === st).length;
    if (!n) continue;
    const li = el('li');
    li.append(statusDot(st), `${st}: ${n}`);
    ul.append(li);
  }
  if (ul.children.length) box.append(ul);
  return box;
}

function renderHome() {
  document.getElementById('inicio-campi').replaceChildren(...Object.entries(CAMPUSES).map(([key, cfg]) => {
    const dl = el('dl', 'campus-dados');
    for (const [k, v] of [['Cidade', cfg.cidade], ['Endereço', cfg.endereco], ['Blocos no mapa', cfg.blocos]]) {
      dl.append(el('dt', null, k), el('dd', null, v));
    }
    const content = ds('div', { slot: 'content', class: 'campus-corpo' }, el('p', null, cfg.descricao), dl);
    const obrasBox = el('div', 'campus-obras', 'Carregando obras...');
    content.append(obrasBox);
    dataReady.then(() => {
      if (obrasLoadError) obrasBox.remove(); // o aviso fica no topo da página
      else obrasBox.replaceWith(obrasSummary(key));
    });
    const button = ds('br-button', { type: 'button', emphasis: 'primary', 'aria-label': `Explorar ${cfg.nome}` }, 'Explorar campus');
    button.addEventListener('click', () => goTo(key));
    const item = el('li');
    item.append(ds('br-card', { class: 'campus-card' },
      ds('div', { slot: 'header' }, el('h3', null, cfg.nome)),
      content,
      ds('div', { slot: 'footer' }, button)));
    return item;
  }));
  dataReady.then(() => {
    if (obrasLoadError) {
      document.getElementById('inicio-avisos').replaceChildren(
        dsMessage('danger', 'Não foi possível carregar os dados das obras. Você ainda pode explorar os mapas.'));
    }
  });
}

async function showScreen(moveFocus) {
  const key = campusFromUrl();
  mapVisible = Boolean(key);
  homeEl.classList.toggle('hidden', mapVisible);
  mapEl.classList.toggle('hidden', !mapVisible);
  container.classList.toggle('hidden', !mapVisible);
  document.querySelector('br-skip-link').classList.toggle('hidden', !mapVisible); // os atalhos são do mapa
  tooltip.classList.add('hidden');
  if (lbState) closeLightbox();
  navKeys.clear();
  hideInfoCard();
  closeMobileSearch();
  searchInput.value = '';
  searchResults.replaceChildren();
  document.title = key ? `${CAMPUSES[key].nome} - ${PAGE_TITLE}` : PAGE_TITLE;
  if (!key) {
    if (moveFocus) homeTitle.focus();
    return;
  }

  document.getElementById('campus-nome').textContent = CAMPUSES[key].nome;
  setObrasPanelOpen(isDesktopLayout());
  if (moveFocus) document.getElementById('busca').focus();
  scheduleFrame();
  if (key === currentCampusKey) return; // já está montado (ou carregando)
  const loaded = await Promise.all([loadCampus(key), dataReady]);
  if (loaded[0] && key === (currentCampusKey ?? key)) applyObrasToMap(key);
}

document.getElementById('btn-campi').addEventListener('click', () => goTo(null));
window.addEventListener('popstate', () => showScreen(true));
renderHome();
showScreen(false);
