import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const $ = id => document.getElementById(id), clone = v => JSON.parse(JSON.stringify(v));
const state = {
  source: 'example',
  config: null,
  scene: null,
  edits: {},
  base: '/output/example',
  view: 'exterior',
  floor: 'all',
  mode: 'rendered',
  tool: 'select',
  selected: null,
  objects: [],
  busy: false,
  history: [],
  future: [],
  loadSerial: 0,
  dirty: false,
  lastPrompt: '',
  phase: 'landing',
  pendingBrief: null,
  pendingPrevious: null,
  pendingPrompt: '',
  lastBrief: null,
  workspaceMode: '3d',
  has3d: false,
  fpSelectedId: null,
  fpBaselineScene: null,
  upload: null
};
let uploadSerial = 0;
const viewport = $('viewport');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true
  });
} catch (e) {
  $('empty').innerHTML = '<h2>WebGL is unavailable</h2><p>Enable hardware acceleration in your browser to use the studio.</p>';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.prepend(renderer.domElement);
const world = new THREE.Scene();
world.background = new THREE.Color('#89949a');
const camera = new THREE.PerspectiveCamera(43, 1, .05, 500);
camera.position.set(22, 17, 22);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = .09;
controls.maxPolarAngle = Math.PI * .49;
controls.minDistance = 1;
controls.maxDistance = 130;
const ambient = new THREE.HemisphereLight(0xd8e2ea, 0x645c50, 1.0);
world.add(ambient);
const sun = new THREE.DirectionalLight(0xffefd5, 2.4);
sun.position.set(- 8, 20, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = - .00015;
sun.shadow.normalBias = .04;
sun.shadow.camera.left = - 24;
sun.shadow.camera.right = 24;
sun.shadow.camera.top = 24;
sun.shadow.camera.bottom = - 24;
sun.shadow.camera.near = .1;
sun.shadow.camera.far = 90;
world.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xdce8ff, 1);
fill.position.set(12, 8, - 12);
world.add(fill);
// A local studio environment; no external HDR dependency or remote tracking.
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0xb9c9d7);
const groundEnv = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), new THREE.MeshBasicMaterial({
  color: 0x68705e,
  side: THREE.DoubleSide
}));
groundEnv.rotation.x = - Math.PI / 2;
groundEnv.position.y = - 5;
envScene.add(groundEnv);
for (const[x, y, z, s] of[[- 7, 9, 6, 5], [8, 5, - 7, 3]]) {
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({
    color: new THREE.Color(3, 2.8, 2.5),
    side: THREE.DoubleSide
  }));
  panel.position.set(x, y, z);
  panel.lookAt(0, 0, 0);
  envScene.add(panel);
}
const pmrem = new THREE.PMREMGenerator(renderer);
const envTarget = pmrem.fromScene(envScene, .06);
world.environment = envTarget.texture;
pmrem.dispose();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({
  color: '#707770',
  roughness: 1
}));
ground.rotation.x = - Math.PI / 2;
ground.position.y = - .23;
ground.receiveShadow = true;
world.add(ground);
const grid = new THREE.GridHelper(80, 80, 0xb2b7bb, 0x7d888d);
grid.position.y = - .21;
grid.material.opacity = .26;
grid.material.transparent = true;
grid.material.depthWrite = false;
world.add(grid);
const axes = new THREE.AxesHelper(3);
axes.position.set(0, .04, 0);
world.add(axes);
const selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0xe5bc77);
selectionBox.visible = false;
selectionBox.material.depthTest = false;
selectionBox.renderOrder = 10;
world.add(selectionBox);
const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setSize(.85);
world.add(gizmo.getHelper());
gizmo.setTranslationSnap(.1);
gizmo.setRotationSnap(THREE.MathUtils.degToRad(5));
gizmo.setScaleSnap(.05);
let model = null, edgeGroup = null, down = null, dragged = false, lastNoticeTimer;
const loader = new GLTFLoader(), ray = new THREE.Raycaster();
function notice(text, error = false, persist = false) {
  clearTimeout(lastNoticeTimer);
  $('notice').textContent = text;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = false;
  if (! persist) lastNoticeTimer = setTimeout(() => $('notice').hidden = true, error ? 14000: 7000);
}
function dirty() {
  state.dirty = true;
  $('dirty').style.color = '#d9b67a';
}
function pushHistory() {
  state.history.push(clone(state.edits));
  if (state.history.length > 50) state.history.shift();
  state.future =[];
}
function refreshHistory() {
  applyAllEdits();
  fillInputs();
  updateSelectionBox();
  dirty();
}
function undo() {
  if (! state.history.length) return;
  state.future.push(clone(state.edits));
  state.edits = state.history.pop();
  refreshHistory();
}
function redo() {
  if (! state.future.length) return;
  state.history.push(clone(state.edits));
  state.edits = state.future.pop();
  refreshHistory();
}
function editable(o) {
  while (o && o !== model) {
    if (o.userData.entity) return o;
    o = o.parent;
  }
  return null;
}
function objectMeshes(object, fn) {
  object.traverse(o => {
    if (o.isMesh && ! o.userData.edge) fn(o);
  });
}
function setTint(object, color) {
  objectMeshes(object, o => {
    const mats = Array.isArray(o.material) ? o.material: [o.material];
    for (const m of mats) if (m.color) {
      m.color.set(color);
      m.map = null;
      m.needsUpdate = true;
    }
  });
}
function rememberOriginal(object) {
  object.userData.originalTransform = {
    position: object.position.toArray(),
    rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
    scale: object.scale.toArray()
  };
  objectMeshes(object, o => {
    o.userData.originalMaterials =(Array.isArray(o.material) ? o.material: [o.material]).map(m => m.clone());
  });
}
function restoreMaterials(object) {
  objectMeshes(object, o => {
    if (o.userData.displayMaterials) {
      const display = Array.isArray(o.userData.displayMaterials) ? o.userData.displayMaterials: [o.userData.displayMaterials];
      display.forEach(m => m.dispose());
      delete o.userData.displayMaterials;
    }
    const old = Array.isArray(o.material) ? o.material: [o.material];
    old.forEach(m => m.dispose());
    const next = o.userData.originalMaterials.map(m => m.clone());
    o.material = next.length === 1 ? next[0]: next;
  });
}
function applyAllEdits() {
  for (const object of state.objects) {
    const base = object.userData.originalTransform,
    edit = state.edits[object.userData.entity] || {};
    object.position.fromArray(edit.position || base.position);
    object.rotation.set(...(edit.rotation || base.rotation));
    object.scale.fromArray(edit.scale || base.scale);
    restoreMaterials(object);
    if (edit.color) setTint(object, edit.color);
  }
  setShading(state.mode);
}
function captureSelected() {
  renderer.shadowMap.needsUpdate = true;
  const o = state.selected;
  if (! o) return;
  const prior = state.edits[o.userData.entity] || {};
  state.edits[o.userData.entity] = {
    ... prior,
    position: o.position.toArray(),
    rotation: [o.rotation.x, o.rotation.y, o.rotation.z],
    scale: o.scale.toArray()
  };
  dirty();
  fillInputs();
  updateSelectionBox();
}
function updateSelectionBox() {
  selectionBox.visible = ! ! state.selected;
  if (state.selected) {
    state.selected.updateWorldMatrix(true, true);
    selectionBox.setFromObject(state.selected);
  }
}
function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  if (tool === 'select') gizmo.detach();
  else if (state.selected) {
    gizmo.setMode(tool);
    gizmo.attach(state.selected);
  }
}
function select(object) {
  state.selected = object;
  gizmo.detach();
  $('object-name').textContent = object ? object.userData.displayName: 'Scene settings';
  $('object-type').textContent = object ? object.userData.category || 'Editable scene object': 'Select an object to inspect its transform.';
  $('selection-status').textContent = object ? object.userData.displayName: 'No object selected';
  $('color').disabled = ! object;
  if (object) {
    let m;
    objectMeshes(object, o => {
      if (! m) {
        const actual = o.userData.displayMaterials || o.material;
        m = Array.isArray(actual) ? actual[0]: actual;
      }
    });
    if (m?.color) $('color').value = '#' + m.color.getHexString();
    if (state.tool !== 'select') {
      gizmo.setMode(state.tool);
      gizmo.attach(object);
    }
  }
  fillInputs();
  updateSelectionBox();
  document.querySelectorAll('[data-entity]').forEach(b => b.classList.toggle('active', b.dataset.entity === object?.userData.entity));
}
function fillInputs() {
  for (const field of['position', 'rotation', 'scale']) for (let i = 0; i < 3; i ++) {
    const input = $(`${field}-${i}`);
    if (! input) continue;
    input.disabled = ! state.selected;
    const a = state.selected ?(field === 'rotation' ?[state.selected.rotation.x, state.selected.rotation.y, state.selected.rotation.z]: state.selected[field].toArray()): [0, 0, 0];
    input.value =(field === 'rotation' ? THREE.MathUtils.radToDeg(a[i]): a[i]).toFixed(2);
  }
}
for (const[field, label] of[['position', 'Location'], ['rotation', 'Rotation'], ['scale', 'Scale']]) {
  const row = document.createElement('div');
  row.className = 'transform-row';
  row.innerHTML = `<span>${label}</span>`;
  ['X', 'Y', 'Z'].forEach((axis, i) => {
    const label = document.createElement('label');
    label.innerHTML = `<span>${axis}</span><input type="number" id="${field}-${i}" step="${field==='rotation'?5:.1}" aria-label="${field} ${axis}" disabled>`;
    row.append(label);
    const control = label.querySelector('input');
    let commitTimer;
    const commit = e => {
      if (! state.selected) return;
      const v = Number(e.target.value);
      if (! Number.isFinite(v) || Math.abs(v) > 500 ||(field === 'scale' &&(v < .05 || v > 20))) {
        fillInputs();
        return;
      }
      const next = field === 'rotation' ? THREE.MathUtils.degToRad(v): v;
      if (Math.abs(state.selected[field][['x', 'y', 'z'][i]] - next) < .000001) {
        fillInputs();
        return;
      }
      pushHistory();
      state.selected[field][['x', 'y', 'z'][i]] = next;
      captureSelected();
    };
    control.addEventListener('change', commit);
    control.addEventListener('blur', commit);
    control.addEventListener('input', e => {
      clearTimeout(commitTimer);
      commitTimer = setTimeout(() => commit(e), 250);
    });
  });
  $('transforms').append(row);
}
gizmo.addEventListener('dragging-changed', e => {
  controls.enabled = ! e.value;
  dragged = true;
  if (e.value) pushHistory();
  else captureSelected();
});
gizmo.addEventListener('objectChange', () => {
  renderer.shadowMap.needsUpdate = true;
  fillInputs();
  updateSelectionBox();
});
renderer.domElement.addEventListener('pointerdown', e => {
  down = {
    x: e.clientX,
    y: e.clientY
  };
  dragged = false;
});
renderer.domElement.addEventListener('pointerup', e => {
  if (! model || ! down || dragged || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), camera);
  const hits = ray.intersectObject(model, true).filter(h => h.object.visible && ! h.object.userData.edge && editable(h.object)?.visible);
  select(hits.length ? editable(hits[0].object): null);
});
function drawOutliner() {
  const filter = $('search').value.toLowerCase();
  $('outliner').replaceChildren();
  for (const o of state.objects) {
    if (! o.visible || !(o.userData.displayName || o.name).toLowerCase().includes(filter)) continue;
    const b = document.createElement('button');
    b.dataset.entity = o.userData.entity;
    b.classList.toggle('active', state.selected === o);
    const icon = document.createElement('span');
    icon.textContent = o.userData.category === 'Furniture' ? '◈': '◇';
    b.append(icon, document.createTextNode(o.userData.displayName || o.name));
    b.title = o.userData.entity;
    b.onclick =() => select(o);
    $('outliner').append(b);
  }
  $('object-count').textContent = state.objects.length;
}
function disposeModel(root) {
  root.traverse(o => {
    if (o.isMesh || o.isLineSegments) {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material: [o.material];
      mats.forEach(m => {
        if (! m) return;
        for (const value of Object.values(m)) if (value?.isTexture) value.dispose();
        m.dispose();
      });
      o.userData.originalMaterials?.forEach(m => m.dispose());
    }
  });
}
function rebuildEdges() {
  if (edgeGroup) {
    world.remove(edgeGroup);
    edgeGroup.traverse(o => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  edgeGroup = new THREE.Group();
  if (model) model.traverse(o => {
    if (! o.isMesh) return;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), new THREE.LineBasicMaterial({
      color: 0x232729,
      transparent: true,
      opacity: .45
    }));
    edge.matrixAutoUpdate = false;
    o.updateWorldMatrix(true, false);
    edge.matrix.copy(o.matrixWorld);
    edge.userData.entity = editable(o);
    edge.visible = editable(o)?.visible !== false;
    edgeGroup.add(edge);
  });
  world.add(edgeGroup);
  edgeGroup.visible = $('edges').checked;
}
async function loadModel({
  fit = true
}
= {}) {
  const serial = ++ state.loadSerial;
  $('status').textContent = 'Loading scene…';
  try {
    const gltf = await loader.loadAsync(`${state.base}/${state.view}.glb`);
    if (serial !== state.loadSerial) {
      disposeModel(gltf.scene);
      return;
    }
    select(null);
    if (model) {
      world.remove(model);
      disposeModel(model);
    }
    model = gltf.scene;
    world.add(model);
    state.objects =[];
    model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()): o.material.clone();
      }
      if (o.userData.entity) state.objects.push(o);
    });
    state.objects.forEach((o, i) => {
      const key = o.userData.source_key || o.userData.entity,
      category = o.userData.category || 'Object',
      id = key.split(':')[1],
      layout = o.userData.level ?(state.scene?.upper_floors ||[]).find(f => f.level === o.userData.level): state.scene,
      room = layout?.rooms.find(r => r.id === id),
      f = layout?.furniture.find(f => f.id === id);
      o.userData.displayName = room ? `${category} / ${room.name}`: f ? `${f.kind[0].toUpperCase()+f.kind.slice(1)} / ${f.id}`: category === 'Wall' ? `Wall segment / ${i+1}`: category === 'Facade' ? `Facade / ${room?.name||id}`: `${category} / ${id||'Ground'}`;
      rememberOriginal(o);
    });
    applyAllEdits();
    updateFloorSelector();
    applyFloorVisibility();
    rebuildEdges();
    drawOutliner();
    $('empty').hidden = true;
    if (fit) frameScene();
    $('status').textContent = 'Scene ready';
    $('scene-badge').textContent = (state.source === 'example' ? 'EXAMPLE' : state.source === 'groq' ? 'GROQ' : 'PROJECT') + ' / ' + (state.scene?.storeys || 1) + ' FLOORS';
    updateStats();
  } catch (e) {
    notice('Could not load 3D model: ' + e.message, true);
    $('status').textContent = 'Model loading failed';
  }
}
function updateFloorSelector() {
  const select = $('floor-view');
  select.replaceChildren();
  const all = document.createElement('option');
  all.value = 'all';
  all.textContent = 'All floors';
  select.append(all);
  for (let i = 0; i <(state.scene?.storeys || 1); i ++) {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = i === 0 ? 'Ground floor': `Floor ${i+1}`;
    select.append(option);
  }
  if (![... select.options].some(o => o.value === state.floor)) state.floor = 'all';
  select.value = state.floor;
  updateRoomCameras();
}
function updateRoomCameras() {
  const level = state.floor === 'all' ? 0 : Number(state.floor);
  const layout = level ? state.scene?.upper_floors?.find(f => f.level === level) : state.scene;
  const dropdown = $('room-camera');
  const previousRoom = dropdown.value;
  dropdown.replaceChildren();
  for (const room of layout?.rooms || []) {
    if (room.kind === 'stairs') continue;
    const option = document.createElement('option');
    option.value = room.id;
    option.textContent = room.name;
    dropdown.append(option);
  }
  if ([...dropdown.options].some(option => option.value === previousRoom)) dropdown.value = previousRoom;
  for (const [id,file,prefix] of [
    ['electrical-report','electrical-concept.json','Electrical'],
    ['plumbing-report','plumbing-concept.json','Plumbing'],
    ['construction-report','construction-concept.json','Structure']]) {
    $(id).href = state.base + '/' + file;
    $(id).hidden = !state.objects.some(o => (o.userData.category || '').startsWith(prefix));
  }
}
$('rebuild-interior').onclick = async () => {
  if (!state.scene || state.busy) return;
  notice('Rebuilding prompt-selected interior, electrical, plumbing and construction concepts. No additional Groq call.', false, true);
  const result = await job('build', {scene:state.scene, edits:state.edits}, $('rebuild-interior'));
  if (!result) return;
  state.base = '/output/' + result.id;
  state.view = 'interior';
  if (state.floor === 'all') state.floor = '0';
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === 'interior'));
  await loadModel();
  notice('Interior and services rebuilt. Use Show all services clearly or select a construction stage.');
};
$('enter-room').onclick = async () => {
  if (!state.scene || state.busy) return;
  const level = state.floor === 'all' ? 0 : Number(state.floor);
  const layout = level ? state.scene.upper_floors.find(f => f.level === level) : state.scene;
  const room = layout.rooms.find(r => r.id === $('room-camera').value);
  if (!room) return;
  state.floor = String(level);
  state.view = 'interior';
  $('ceilings-view').checked = true;
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === 'interior'));
  await loadModel({fit:false});
  const height = 0.22 + (layout.elevation || 0) + 1.6;
  const contents = layout.furniture.filter(f => f.room_id === room.id);
  const focus = contents.find(f => f.kind === 'bed') || contents.find(f => f.kind === 'sofa') || contents[0];
  const tx = focus?.x ?? room.x + room.width / 2;
  const ty = focus?.y ?? room.y + room.depth / 2;
  const candidates = [
    [room.x+0.5,room.y+0.5], [room.x+room.width-0.5,room.y+0.5],
    [room.x+0.5,room.y+room.depth-0.5], [room.x+room.width-0.5,room.y+room.depth-0.5]
  ];
  const clear = candidates.filter(([x,y]) => contents.every(f => {
    const rotated = Math.abs(f.rotation_deg % 180) > 45;
    const w = rotated ? f.depth : f.width, d = rotated ? f.width : f.depth;
    return Math.abs(x-f.x)>w/2+0.15 || Math.abs(y-f.y)>d/2+0.15;
  }));
  const position = (clear.length ? clear : candidates).sort((a,b) => Math.hypot(b[0]-tx,b[1]-ty)-Math.hypot(a[0]-tx,a[1]-ty))[0];
  camera.position.set(position[0], height, -position[1]);
  controls.target.set(tx, focus ? height-0.85 : height-0.15, -ty);
  controls.minDistance = 0.1;
  controls.update();
  notice('Eye-level room view. Drag to orbit; scroll to zoom.');
};
function updateLayerLabel() {
  const phase = $('construction-view').value;
  const services = ['electrical-view','cold-view','hot-view','drain-view'].some(id => $(id).checked);
  const label = phase !== 'finished' ? phase.toUpperCase() : services ? ($('electrical-isolate').checked ? 'SERVICES ISOLATED' : 'BUILDING + SERVICES') : 'FINISHED';
  $('view-mode-label').textContent = label + ' / ' + state.mode.toUpperCase();
}
$('normal-view').onclick = async () => {
  if (!state.scene || state.busy) return;
  for (const id of ['electrical-view','cold-view','hot-view','drain-view','electrical-isolate']) $(id).checked = false;
  $('construction-view').value = 'finished';
  $('ceilings-view').checked = false;
  state.floor = 'all';
  state.view = 'exterior';
  $('exposure').value = '1';
  $('exposure-value').textContent = '1.0';
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === 'exterior'));
  setShading('rendered');
  await loadModel();
  notice('Normal building view restored. Your design and object edits are preserved.');
};
function applyFloorVisibility() {
  select(null);
  const electrical = $('electrical-view').checked;
  const networks = ['cold', 'hot', 'drain'].filter(k => $(k+'-view').checked);
  const isolate = (electrical || networks.length > 0) && $('electrical-isolate').checked;
  const phase = $('construction-view').value;
  for (const o of state.objects) {
    const category = o.userData.category || '';
    const sameFloor = state.floor === 'all' || (o.userData.level || 0) === Number(state.floor);
    let visible;
    if (category.startsWith('Electrical')) visible = electrical;
    else if (category.startsWith('Plumbing ')) visible = networks.includes(category.slice(9));
    else if (category === 'Ceiling') visible = phase === 'finished' && !isolate && $('ceilings-view').checked;
    else if (category.startsWith('Structure ')) visible = phase === 'frame';
    else if (category === 'Rebar concept') visible = phase === 'rebar';
    else if (category === 'Formwork concept') visible = phase === 'formwork';
    else visible = phase === 'finished' && (!isolate || category === 'Floor');
    o.visible = sameFloor && visible;
  }
  renderer.shadowMap.needsUpdate = true;
  updateLayerLabel();
  drawOutliner();
}
for (const id of ['electrical-view', 'electrical-isolate', 'cold-view', 'hot-view', 'drain-view', 'construction-view', 'ceilings-view']) $(id).onchange = () => {
  applyFloorVisibility();
  rebuildEdges();
};
$('show-services').onclick = () => {
  for (const id of ['electrical-view','cold-view','hot-view','drain-view','electrical-isolate']) $(id).checked = true;
  $('construction-view').value = 'finished';
  setShading('material');
  applyFloorVisibility();
  rebuildEdges();
  frameScene();
  if (!state.objects.some(o => (o.userData.category || '').startsWith('Plumbing'))) {
    notice('This older model needs Rebuild interior + services first.', true);
  } else notice('Amber/blue: electrical · Cyan: cold water · Red: hot water · Brown: drainage. Concept only.');
};
$('floor-view').onchange = e => {
  state.floor = e.target.value;
  updateRoomCameras();
  applyFloorVisibility();
  rebuildEdges();
  frameScene();
};
function updateStats() {
  let tris = 0;
  model?.traverse(o => {
    if (o.isMesh) tris +=(o.geometry.index?.count || o.geometry.attributes.position.count) / 3;
  });
  $('stats').textContent = `${state.objects.length} OBJECTS · ${Math.round(tris).toLocaleString()} TRIANGLES`;
}
function frameScene() {
  if (! model) return;
  const box = new THREE.Box3();
  for (const o of state.objects) if (o.visible) box.union(new THREE.Box3().setFromObject(o));
  if (box.isEmpty()) box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3()),
  size = box.getSize(new THREE.Vector3());
  center.y = Math.max(center.y, 1);
  controls.target.copy(center);
  const halfFov = Math.min(THREE.MathUtils.degToRad(camera.fov) / 2, Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect));
  const d = size.length() / 2 / Math.sin(halfFov) * 1.04;
  camera.position.copy(center).add(new THREE.Vector3(.70, .55, .85).normalize().multiplyScalar(d));
  controls.maxDistance = Math.max(130, d * 3);
  camera.far = Math.max(500, d * 10);
  camera.updateProjectionMatrix();
  controls.update();
  sun.target.position.copy(center);
  sun.position.copy(center).add(new THREE.Vector3(- 12, 20, 15));
  grid.position.x = center.x;
  grid.position.z = center.z;
}
function setShading(mode) {
  renderer.shadowMap.needsUpdate = true;
  state.mode = mode;
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  if (model) model.traverse(o => {
    if (! o.isMesh) return;
    if (o.userData.displayMaterials) {
      const old = Array.isArray(o.material) ? o.material: [o.material];
      old.forEach(m => m.dispose());
      o.material = o.userData.displayMaterials;
      delete o.userData.displayMaterials;
    }
    const category = editable(o)?.userData.category || '';
    const service = /^(Electrical|Plumbing|Rebar)/.test(category);
    if ((mode === 'wireframe' || mode === 'solid') && !service) {
      o.userData.displayMaterials = o.material;
      const mat = new THREE.MeshStandardMaterial({
        color: mode === 'solid' ? 0xb0b7bd: 0xc4d0d6,
        roughness: .8,
        metalness: 0,
        wireframe: mode === 'wireframe',
        side: THREE.DoubleSide
      });
      o.material = mat;
    }
  });
  const rendered = mode === 'rendered';
  sun.intensity = rendered ? 2.4 : mode === 'solid' ? 1.8 : 1.5;
  ambient.intensity = rendered ? 1.0 : 1.25;
  sun.castShadow = (rendered || mode === 'solid') && $('shadows').checked;
  ground.material.color.set(rendered ? '#707770': '#303942');
  world.background.set(rendered ? '#89949a': '#303942');
  world.environmentIntensity = mode === 'material' ? 1.5: 1;
  renderer.toneMappingExposure = Number($('exposure').value);
  updateLayerLabel();
}
async function api(path, payload) {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Studio-Token': state.config?.token || ''
    },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (e) {
    if (res.status === 404) throw new Error('Purana server chal raha hai — naye endpoints available nahi. Terminal mein Ctrl+C karke ./realistic-studio/run.sh --port 8504 chalayein.');
    throw new Error(`Server ne JSON ke bajaye ${res.status} response diya. Server restart karein.`);
  }
  if (! res.ok) throw new Error(data.message || 'Request failed');
  return data;
}
function setBusy(busy, button) {
  state.busy = busy;
  for (const id of['render', 'export-glb', 'export-blend', 'open', 'rebuild-interior', 'enter-room', 'normal-view', 'chat-send', 'load-example', 'start', 'build-from-floorplan', 'landing-attach', 'chat-attach']) {
    const el = $(id);
    if (el) el.disabled = busy;
  }
  document.querySelectorAll('button.busy').forEach(b => b.classList.remove('busy'));
  if (busy && button) button.classList.add('busy');
}
async function job(kind, payload, button) {
  if (state.busy) return null;
  setBusy(true, button);
  try {
    const created = await api('/api/' + kind, payload);
    let result;
    for (; ; ) {
      await new Promise(r => setTimeout(r, 1300));
      const response = await fetch('/api/jobs/' + created.id);
      result = await response.json();
      $('status').textContent = result.message || result.status;
      if (['complete', 'failed', 'needs_input'].includes(result.status)) break;
    }
    if (result.status !== 'complete') {
      $('status').textContent = result.status === 'needs_input' ? 'Design needs clarification': 'Generation failed';
      notice(result.message, true, true);
      return null;
    }
    return result;
  } catch (e) {
    notice(e.message, true, true);
    $('status').textContent = 'Action failed';
    return null;
  } finally {
    setBusy(false);
  }
}
function showStudio() {
  $('landing').hidden = true;
  $('studio').hidden = false;
  document.body.classList.add('in-studio');
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}
function addBubble(role, content) {
  const log = $('chat-log');
  const empty = log.querySelector('.chat-empty');
  if (empty) empty.remove();
  const message = document.createElement('div');
  message.className = `chat-msg ${role}`;
  if (role !== 'system') {
    const who = document.createElement('span');
    who.className = 'chat-who';
    who.textContent = role === 'user' ? 'You' : role === 'error' ? 'Problem' : 'FORM AI';
    message.append(who);
  }
  const body = document.createElement('div');
  body.className = 'chat-body';
  if (typeof content === 'string') body.textContent = content;
  else body.append(content);
  message.append(body);
  log.append(message);
  log.scrollTop = log.scrollHeight;
  return message;
}
function addTyping(text) {
  const wrap = document.createElement('div');
  wrap.className = 'chat-typing';
  const dots = document.createElement('span');
  dots.className = 'typing-dots';
  dots.innerHTML = '<i></i><i></i><i></i>';
  const label = document.createElement('span');
  label.textContent = text;
  wrap.append(dots, label);
  return addBubble('ai', wrap);
}
function designExplanation(scene, brief) {
  const card = document.createElement('section');
  card.className = 'design-explanation';
  const heading = document.createElement('div');
  heading.className = 'explanation-heading';
  heading.innerHTML = '<span class="explanation-icon">⌂</span><div><strong>Design walkthrough</strong><small>Generated scene ka breakdown</small></div>';
  card.append(heading);

  const stats = document.createElement('div');
  stats.className = 'explanation-stats';
  for (const [icon, label, value] of [
    ['▱', 'Footprint', `${scene.width} × ${scene.depth} m`],
    ['▦', 'Floors', `${scene.storeys}`],
    ['⌖', 'Form', `${scene.shape || 'Custom'}${scene.shape === 'L' ? ' · ' + (scene.courtyard_corner || 'rear-right') : ''}`]
  ]) {
    const stat = document.createElement('div');
    stat.className = 'explanation-stat';
    stat.innerHTML = `<span class="explanation-icon">${icon}</span><small>${label}</small><strong></strong>`;
    stat.querySelector('strong').textContent = value;
    stats.append(stat);
  }
  card.append(stats);

  const floorLayouts = [{name: 'Ground floor', rooms: scene.rooms, furniture: scene.furniture}];
  for (const floor of scene.upper_floors || []) {
    floorLayouts.push({name: floor.name || `Floor ${floor.level + 1}`, rooms: floor.rooms, furniture: floor.furniture});
  }
  for (const floor of floorLayouts) {
    const section = document.createElement('section');
    section.className = 'explanation-section';
    const title = document.createElement('h4');
    const floorIcon = document.createElement('span');
    floorIcon.className = 'explanation-icon';
    floorIcon.textContent = '▤';
    title.append(floorIcon, document.createTextNode(`${floor.name} · ${(floor.rooms || []).length} spaces`));
    section.append(title);
    const table = document.createElement('table');
    table.className = 'explanation-table';
    table.innerHTML = '<thead><tr><th>Space</th><th>Size</th><th>Furnishing</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const room of floor.rooms || []) {
      const area = room.width * room.depth;
      const furnishings = (floor.furniture || [])
        .filter(item => item.room_id === room.id)
        .reduce((counts, item) => {
          counts[item.kind] = (counts[item.kind] || 0) + 1;
          return counts;
        }, {});
      const furnitureText = Object.entries(furnishings)
        .map(([kind, count]) => `${count > 1 ? `${count}× ` : ''}${kind.replaceAll('_', ' ')}`)
        .join(' · ');
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = room.name;
      const size = document.createElement('td');
      size.textContent = `${room.width} × ${room.depth} m`;
      const areaLabel = document.createElement('small');
      areaLabel.textContent = `${area.toFixed(1)} m²`;
      size.append(document.createElement('br'), areaLabel);
      const furnishing = document.createElement('td');
      furnishing.textContent = furnitureText || '—';
      row.append(name, size, furnishing);
      body.append(row);
    }
    table.append(body);
    section.append(table);
    card.append(section);
  }

  if (brief?.rooms?.length) {
    const attached = brief.rooms.filter(room => room.kind === 'bathroom' && room.attached_to);
    if (attached.length) {
      const roomNames = new Map(brief.rooms.map(room => [room.id, room.name]));
      const section = document.createElement('section');
      section.className = 'explanation-section';
      const title = document.createElement('h4');
      title.innerHTML = '<span class="explanation-icon">♨</span>Attached bathrooms';
      const list = document.createElement('ul');
      for (const room of attached) {
        const item = document.createElement('li');
        item.textContent = `${room.name} → ${roomNames.get(room.attached_to) || room.attached_to}`;
        list.append(item);
      }
      section.append(title, list);
      card.append(section);
    }
  }

  if (scene.site) {
    const site = scene.site;
    const section = document.createElement('section');
    section.className = 'explanation-section';
    const title = document.createElement('h4');
    title.innerHTML = '<span class="explanation-icon">◈</span>Plot & outdoor';
    const detail = document.createElement('p');
    detail.textContent = `${site.width} × ${site.depth} m plot${site.pool ? ` · Pool ${site.pool.width} × ${site.pool.depth} m` : ''}${site.park ? ` · Landscaped area ${Math.round(site.park.width * site.park.depth)} m²` : ''}${site.parking?.length ? ` · ${site.parking.length} parking bays` : ''}.`;
    section.append(title, detail);
    card.append(section);
  }

  const architecture = scene.architecture;
  if (architecture) {
    const details = [
      ['Entrance', `${architecture.entrance_style} · porch ${architecture.porch_width} × ${architecture.porch_depth} m`],
      ['Facade & roof', `${architecture.parapet_profile} parapet · ${architecture.roof_overhang} m overhang${architecture.facade_panels ? ' · facade panels' : ''}`],
      ['Screens & courtyard', `${architecture.screens ? `${architecture.screen_spacing} m screen spacing` : 'No screens'} · ${architecture.pergola ? 'pergola included' : 'no pergola'}`],
      ['Windows', `ratio ${architecture.window_ratio} · height ${architecture.window_height} m · sill ${architecture.window_sill} m`]
    ];
    const section = document.createElement('section');
    section.className = 'explanation-section';
    const title = document.createElement('h4');
    title.innerHTML = '<span class="explanation-icon">▧</span>Architecture';
    const list = document.createElement('dl');
    for (const [label, value] of details) {
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      list.append(term, description);
    }
    section.append(title, list);
    card.append(section);
  }

  const finishes = [];
  for (const [scope, palette] of [['Whole-building palette', scene.materials], ...floorLayouts.flatMap(floor => (floor.rooms || []).map(room => [room.name, room.materials]))]) {
    if (!palette) continue;
    for (const [role, material] of Object.entries(palette)) {
      if (material?.finish) finishes.push(`${scope} — ${role}: ${material.finish}`);
    }
  }
  if (finishes.length) {
    const section = document.createElement('section');
    section.className = 'explanation-section';
    const title = document.createElement('h4');
    title.innerHTML = '<span class="explanation-icon">◉</span>Material finishes';
    const list = document.createElement('ul');
    for (const finish of finishes) {
      const item = document.createElement('li');
      item.textContent = finish;
      list.append(item);
    }
    section.append(title, list);
    card.append(section);
  }
  const validation = document.createElement('div');
  validation.className = 'explanation-validation';
  validation.innerHTML = '<span class="explanation-icon">✓</span><span>Scene local geometry validation pass karke export hui.</span>';
  card.append(validation);
  return card;
}
function addInterpretation(packet, previous) {
  const brief = packet?.brief;
  const wrap = document.createElement('div');
  wrap.className = 'brief-review';

  const header = document.createElement('div');
  header.className = 'brief-review-heading';
  const icon = document.createElement('span');
  icon.className = 'brief-review-icon';
  icon.textContent = '⌂';
  const headingCopy = document.createElement('span');
  headingCopy.className = 'brief-review-title';
  const title = document.createElement('strong');
  title.textContent = 'Design brief ready';
  const subtitle = document.createElement('small');
  subtitle.textContent = 'Build se pehle requirements review karein';
  headingCopy.append(title, subtitle);
  const status = document.createElement('span');
  status.className = 'brief-review-status';
  status.textContent = 'REVIEW';
  header.append(icon, headingCopy, status);
  wrap.append(header);

  if (packet?.message) {
    const intro = document.createElement('p');
    intro.className = 'brief-review-intro';
    intro.textContent = packet.message;
    wrap.append(intro);
  }

  if (brief) {
    const overview = document.createElement('div');
    overview.className = 'brief-overview';
    const overviewItems = [
      ['▱', 'Footprint', `${brief.width} × ${brief.depth} m`],
      ['▦', 'Floors', `${brief.storeys}`],
      ['⌖', 'Layout', `${brief.shape}${brief.shape === 'L' ? ` · ${brief.courtyard_corner || 'rear-right'}` : ''}`]
    ];
    for (const [symbol, label, value] of overviewItems) {
      const item = document.createElement('div');
      item.className = 'brief-overview-item';
      const itemIcon = document.createElement('span');
      itemIcon.className = 'brief-overview-icon';
      itemIcon.textContent = symbol;
      const copy = document.createElement('span');
      copy.className = 'brief-overview-copy';
      const labelNode = document.createElement('small');
      labelNode.textContent = label;
      const valueNode = document.createElement('strong');
      valueNode.textContent = value;
      copy.append(labelNode, valueNode);
      item.append(itemIcon, copy);
      overview.append(item);
    }
    wrap.append(overview);

    const addFloor = (floorName, rooms) => {
      const section = document.createElement('section');
      section.className = 'brief-review-section';
      const sectionTitle = document.createElement('h4');
      const sectionIcon = document.createElement('span');
      sectionIcon.className = 'brief-section-icon';
      sectionIcon.textContent = '▤';
      const sectionLabel = document.createElement('span');
      sectionLabel.textContent = `${floorName} · ${rooms.length} spaces`;
      sectionTitle.append(sectionIcon, sectionLabel);
      section.append(sectionTitle);

      const table = document.createElement('table');
      table.className = 'brief-rooms-table';
      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');
      for (const label of ['Room', 'Target / min area', 'Min width']) {
        const cell = document.createElement('th');
        cell.textContent = label;
        headerRow.append(cell);
      }
      thead.append(headerRow);
      const tbody = document.createElement('tbody');
      for (const room of rooms) {
        const row = document.createElement('tr');
        const name = document.createElement('th');
        name.scope = 'row';
        const roomName = document.createElement('span');
        roomName.textContent = room.name;
        name.append(roomName);
        if (room.furniture?.length) {
          const furniture = document.createElement('small');
          furniture.className = 'brief-room-furniture';
          furniture.textContent = `Furniture · ${room.furniture.map(kind => kind.replaceAll('_', ' ')).join(', ')}`;
          name.append(furniture);
        }
        if (room.attached_to) {
          const relation = document.createElement('small');
          const linked = rooms.find(candidate => candidate.id === room.attached_to);
          relation.textContent = `↳ attached to ${linked?.name || room.attached_to}`;
          name.append(relation);
        }
        const area = document.createElement('td');
        area.textContent = room.minimum_area != null
          ? `${room.target_area} / ${room.minimum_area} m²`
          : `${room.target_area} m² target`;
        const width = document.createElement('td');
        width.textContent = room.minimum_width != null ? `${room.minimum_width} m` : '—';
        row.append(name, area, width);
        tbody.append(row);
      }
      table.append(thead, tbody);
      section.append(table);
      wrap.append(section);
    };
    addFloor('Ground floor', brief.rooms || []);
    for (const group of brief.upper_floors || []) {
      addFloor(`Upper floor${group.levels.length > 1 ? 's' : ''} ${group.levels.map(level => level + 1).join(', ')}`, group.rooms || []);
    }

    const details = [];
    if (brief.site) {
      const siteParts = [];
      if (brief.site.pool_width) siteParts.push(`Pool ${brief.site.pool_width} × ${brief.site.pool_depth} m`);
      if (brief.site.parking_spaces) siteParts.push(`${brief.site.parking_spaces} parking`);
      if (brief.site.park_area) siteParts.push(`${brief.site.park_area} m² landscaping`);
      if (brief.site.width || brief.site.depth) siteParts.push(`Plot ${brief.site.width || 'auto'} × ${brief.site.depth || 'auto'} m`);
      if (siteParts.length) details.push(['◈', 'Site & outdoor', siteParts.join(' · ')]);
    }
    if (brief.architecture) {
      const architecture = brief.architecture;
      const features = [
        architecture.entrance_style && `${architecture.entrance_style} entrance`,
        architecture.porch_width && architecture.porch_depth && `porch ${architecture.porch_width} × ${architecture.porch_depth} m`,
        architecture.parapet_profile && `${architecture.parapet_profile} parapet`,
        architecture.pergola && 'open pergola',
        architecture.screens && `${architecture.screen_spacing} m screen spacing`,
        architecture.window_ratio != null && `windows ${architecture.window_ratio} ratio`
      ].filter(Boolean);
      if (features.length) details.push(['▧', 'Architecture', features.join(' · ')]);
    }
    if (brief.interior_style) details.push(['✧', 'Interior style', brief.interior_style]);
    const materialEntries = [];
    for (const [scope, palette] of [['Overall', brief.materials], ...(brief.rooms || []).map(room => [room.name, room.materials])]) {
      if (!palette) continue;
      for (const [role, material] of Object.entries(palette)) {
        if (material?.finish) materialEntries.push(`${scope} ${role}: ${material.finish}`);
      }
    }
    if (materialEntries.length) details.push(['◉', 'Material finishes', materialEntries.join(' · ')]);
    if (details.length) {
      const section = document.createElement('section');
      section.className = 'brief-review-section brief-detail-grid';
      for (const [symbol, label, value] of details) {
        const row = document.createElement('div');
        row.className = 'brief-detail-item';
        const detailIcon = document.createElement('span');
        detailIcon.className = 'brief-section-icon';
        detailIcon.textContent = symbol;
        const copy = document.createElement('span');
        copy.className = 'brief-detail-copy';
        const detailLabel = document.createElement('small');
        detailLabel.textContent = label;
        const detailValue = document.createElement('strong');
        detailValue.textContent = value;
        copy.append(detailLabel, detailValue);
        row.append(detailIcon, copy);
        section.append(row);
      }
      wrap.append(section);
    }
  }

  if (packet?.assumptions?.length || packet?.unsupported?.length) {
    const notes = document.createElement('details');
    notes.className = 'brief-review-notes';
    const summary = document.createElement('summary');
    summary.textContent = packet.unsupported?.length ? 'Notes & unsupported requests' : 'Planning notes';
    notes.append(summary);
    for (const text of [...(packet.assumptions || []), ...(packet.unsupported || [])]) {
      const note = document.createElement('p');
      note.textContent = text;
      notes.append(note);
    }
    wrap.append(notes);
  }

  if (brief) {
    const actions = document.createElement('div');
    actions.className = 'brief-review-actions';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'primary';
    confirm.textContent = previous ? 'Seedha 3D update karo' : 'Seedha 3D banao';
    confirm.onclick = () => confirmBuild(packet.brief, previous, confirm);
    const floorPlan = document.createElement('button');
    floorPlan.type = 'button';
    floorPlan.className = 'quiet';
    floorPlan.textContent = 'Pehle 2D Floor Map dikhao';
    floorPlan.onclick = () => prepareFloorMap(packet.brief, previous, floorPlan);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'quiet';
    edit.textContent = 'Requirements badlein';
    edit.onclick = () => {
      state.pendingBrief = null;
      state.phase = 'editing';
      $('chat-input').value = state.pendingPrompt;
      $('chat-input').focus();
    };
    actions.append(confirm, floorPlan, edit);
    wrap.append(actions);
  }
  addBubble('ai', wrap);
}
const FLOORPLAN_SCALE = 44;
const FLOORPLAN_PADDING = .65;
let floorPlanDrag = null;
let floorPlanValidationSerial = 0;
function floorPlanLayout() {
  if (!state.scene) return null;
  const level = Number($('floorplan-floor').value || 0);
  if (!level) return { layout: state.scene, level: 0 };
  const upper = (state.scene.upper_floors || []).find(floor => floor.level === level);
  return upper ? { layout: upper, level } : { layout: state.scene, level: 0 };
}
function updateFloorPlanFloors() {
  const select = $('floorplan-floor');
  select.replaceChildren();
  const ground = document.createElement('option');
  ground.value = '0';
  ground.textContent = 'Ground floor';
  select.append(ground);
  for (const floor of state.scene?.upper_floors || []) {
    const option = document.createElement('option');
    option.value = String(floor.level);
    option.textContent = floor.name || `Floor ${floor.level + 1}`;
    select.append(option);
  }
  select.value = '0';
}
function floorPlanColor(color) {
  if (!color) return '#c6b99d';
  return '#' + ['r', 'g', 'b'].map(key => Math.round(Math.max(0, Math.min(1, color[key])) * 255).toString(16).padStart(2, '0')).join('');
}
function drawFloorPlan() {
  const svg = $('floorplan-svg');
  svg.replaceChildren();
  const active = floorPlanLayout();
  if (!active) return;
  const { layout, level } = active;
  const scene = state.scene;
  const scale = FLOORPLAN_SCALE;
  const padding = FLOORPLAN_PADDING;
  const width = (scene.width + padding * 2) * scale;
  const height = (scene.depth + padding * 2) * scale;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, text = null) => {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== null) node.textContent = text;
    return node;
  };
  const left = x => (x + padding) * scale;
  const top = y => (scene.depth - y + padding) * scale;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.append(el('rect', { x: left(0), y: top(scene.depth), width: scene.width * scale, height: scene.depth * scale, class: 'floorplan-outline' }));
  for (const room of layout.rooms || []) {
    const x = left(room.x);
    const y = top(room.y + room.depth);
    const w = room.width * scale;
    const h = room.depth * scale;
    const fill = room.floor_color ? floorPlanColor(room.floor_color) : '#b9ad91';
    svg.append(el('rect', { x, y, width: w, height: h, fill, class: 'floorplan-room' }));
    svg.append(el('text', { x: x + w / 2, y: y + h / 2, class: 'floorplan-room-label' }, room.name || room.kind || 'Room'));
    svg.append(el('text', { x: x + w / 2, y: y + h / 2 + 14, class: 'floorplan-room-area' }, `${(room.width * room.depth).toFixed(1)} m²`));
  }
  for (const opening of layout.openings || []) {
    const x = left(opening.x);
    const y = top(opening.y);
    const attrs = opening.axis === 'x'
      ? { x1: x, y1: y, x2: x + opening.width * scale, y2: y }
      : { x1: x, y1: y, x2: x, y2: y - opening.width * scale };
    svg.append(el('line', { ...attrs, class: `floorplan-opening ${opening.kind}` }));
  }
  for (const item of layout.furniture || []) {
    const centerX = left(item.x + item.width / 2);
    const centerY = top(item.y + item.depth / 2);
    const group = el('g', {
      transform: `translate(${centerX} ${centerY}) rotate(${-item.rotation_deg})`,
      class: `floorplan-furniture${item.id === state.fpSelectedId ? ' selected' : ''}`,
      'data-furniture-id': item.id,
      role: 'button',
      tabindex: 0,
      'aria-label': `Move ${item.kind}`
    });
    group.append(el('rect', { x: -item.width * scale / 2, y: -item.depth * scale / 2, width: item.width * scale, height: item.depth * scale, rx: 3 }));
    group.append(el('text', { x: 0, y: 3 }, item.kind.replaceAll('_', ' ')));
    svg.append(group);
  }
  const selected = (layout.furniture || []).find(item => item.id === state.fpSelectedId);
  $('floorplan-selected').textContent = selected
    ? `${selected.kind.toUpperCase()} · ${selected.x.toFixed(1)}, ${selected.y.toFixed(1)} m · ${Math.round(selected.rotation_deg)}°`
    : 'Furniture ko drag karke move karein';
  $('fp-rot-left').disabled = !selected;
  $('fp-rot-right').disabled = !selected;
  $('fp-reset').disabled = !state.fpBaselineScene;
  $('build-from-floorplan').textContent = state.has3d ? '◈ 3D Update Karein' : '◈ 3D Visualization Banao';
  $('floorplan-dims').textContent = `${level === 0 ? 'Ground floor' : `Floor ${level + 1}`} · ${scene.width} × ${scene.depth} m`;
  svg.onpointerdown = event => {
    const group = event.target.closest('[data-furniture-id]');
    if (!group) return;
    const item = (floorPlanLayout()?.layout.furniture || []).find(candidate => candidate.id === group.dataset.furnitureId);
    if (!item) return;
    event.preventDefault();
    state.fpSelectedId = item.id;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const start = point.matrixTransform(svg.getScreenCTM().inverse());
    floorPlanDrag = { pointerId: event.pointerId, itemId: item.id, x: item.x, y: item.y, startX: start.x, startY: start.y };
    svg.setPointerCapture(event.pointerId);
    drawFloorPlan();
  };
  svg.onpointermove = event => {
    if (!floorPlanDrag || floorPlanDrag.pointerId !== event.pointerId) return;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const current = point.matrixTransform(svg.getScreenCTM().inverse());
    const item = (floorPlanLayout()?.layout.furniture || []).find(candidate => candidate.id === floorPlanDrag.itemId);
    if (!item) return;
    item.x = Math.round((floorPlanDrag.x + (current.x - floorPlanDrag.startX) / scale) * 10) / 10;
    item.y = Math.round((floorPlanDrag.y - (current.y - floorPlanDrag.startY) / scale) * 10) / 10;
    dirty();
    drawFloorPlan();
  };
  svg.onpointerup = async event => {
    if (!floorPlanDrag || floorPlanDrag.pointerId !== event.pointerId) return;
    floorPlanDrag = null;
    await validateFloorPlan();
  };
  svg.onpointercancel = () => { floorPlanDrag = null; };
}
async function validateFloorPlan() {
  if (!state.scene) return false;
  const serial = ++floorPlanValidationSerial;
  try {
    const result = await api('/api/validate-scene', { scene: state.scene });
    if (serial !== floorPlanValidationSerial) return result.valid;
    const badge = $('floorplan-status');
    badge.textContent = result.valid ? 'Valid layout' : (result.errors?.[0] || 'Invalid placement');
    badge.classList.toggle('invalid', !result.valid);
    return result.valid;
  } catch (error) {
    if (serial === floorPlanValidationSerial) {
      $('floorplan-status').textContent = error.message || 'Validation failed';
      $('floorplan-status').classList.add('invalid');
    }
    return false;
  }
}
function setWorkspaceMode(mode) {
  if (mode === '3d' && !state.has3d) return;
  state.workspaceMode = mode;
  const isFloorPlan = mode === 'floorplan';
  document.querySelectorAll('#workspace-mode button').forEach(button => button.classList.toggle('active', button.dataset.workspace === mode));
  $('workspace-mode').hidden = !state.scene;
  document.querySelector('[data-workspace="3d"]').disabled = !state.has3d;
  $('viewport').hidden = isFloorPlan;
  $('floorplan-panel').hidden = !isFloorPlan;
  document.querySelectorAll('.view-tabs, #floor-view, #view-mode-label, #normal-view, #fit').forEach(element => { element.hidden = isFloorPlan; });
  if (isFloorPlan) drawFloorPlan();
  $('stats').textContent = isFloorPlan ? 'FORM / 2D FLOOR MAP' : 'FORM / 3D WORKSPACE';
  drawOutliner();
}
function needsLayoutSuggestion(message) {
  return Boolean(message?.includes('Local planner could not fit this brief') || message?.includes('Parking/park do not fit the supplied plot'));
}
async function prepareFloorMap(brief, previous, button) {
  if (state.busy) return;
  addBubble('user', 'Pehle 2D Floor Map dikhao.');
  state.pendingBrief = brief;
  state.pendingPrevious = previous || null;
  setBusy(true, button);
  const typing = addTyping('2D floor map tayyar ho raha hai…');
  let result;
  try {
    result = await runJob('plan-brief', { brief, previous: previous || null });
  } catch (e) {
    typing.remove();
    setBusy(false);
    notice(e.message, true, true);
    $('status').textContent = 'Action failed';
    return;
  }
  typing.remove();
  setBusy(false);
  if (result.status !== 'complete') {
    if (needsLayoutSuggestion(result.message)) {
      state.phase = 'clarify';
      state.pendingBrief = brief;
      state.pendingPrevious = previous || null;
      addLayoutSuggestions(result.message);
      return;
    }
    $('status').textContent = result.status === 'needs_input' ? 'Design needs clarification' : 'Generation failed';
    notice(result.message, true, true);
    return;
  }
  state.scene = result.scene;
  state.edits = {};
  state.history = [];
  state.future = [];
  state.fpBaselineScene = clone(result.scene);
  state.fpSelectedId = null;
  state.has3d = Boolean(model);
  state.lastBrief = clone(brief);
  state.pendingBrief = null;
  state.pendingPrevious = null;
  state.phase = 'ready';
  updateFloorPlanFloors();
  $('workspace-mode').hidden = false;
  document.querySelector('[data-workspace="3d"]').disabled = !state.has3d;
  setWorkspaceMode('floorplan');
  dirty();
  addBubble('ai', '2D floor map ready hai. Furniture ko drag karke move karein ya rotate buttons use karein; phir “3D Visualization Banao” dabayein.');
  await validateFloorPlan();
}

function setUploadNote(message) {
  for (const id of ['landing-upload-note', 'chat-upload-note']) {
    const element = $(id);
    element.textContent = message || '';
    element.hidden = !message;
  }
}
function renderUploadPreview() {
  for (const prefix of ['landing', 'chat']) {
    const box = $(`${prefix}-image-preview`);
    const image = box.querySelector('img');
    const meta = box.querySelector('.upload-meta');
    box.hidden = !state.upload;
    if (state.upload) image.src = state.upload.dataUrl;
    else image.removeAttribute('src');
    meta.textContent = state.upload ? `${state.upload.name} · ${state.upload.width} × ${state.upload.height} px` : '';
  }
  $('start').firstChild.nodeValue = state.upload ? 'Analyze floor plan ' : 'Start design ';
  $('chat-send').textContent = state.upload ? 'Analyze' : 'Send';
}
function readUpload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Image file read nahi ho saki.'));
    reader.readAsDataURL(file);
  });
}
function decodeUpload(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Ye valid image file nahi hai.'));
    image.src = src;
  });
}
async function prepareUpload(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw new Error('Sirf PNG, JPEG ya WebP floor plan image upload karein.');
  if (file.size > 25000000) throw new Error('Image 25 MB se bari hai. Chhoti image choose karein.');
  const original = await readUpload(file);
  const image = await decodeUpload(original);
  if (image.naturalWidth < 64 || image.naturalHeight < 64)
    throw new Error('Floor plan image minimum 64 × 64 pixels honi chahiye.');
  let width = image.naturalWidth, height = image.naturalHeight, dataUrl = original;
  if (dataUrl.length > 7500000 || Math.max(width, height) > 3000) {
    let scale = Math.min(1, 3000 / Math.max(width, height));
    let compressed = null;
    for (let attempt = 0; attempt < 8 && !compressed; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.84, 0.74]) {
        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (candidate.length <= 7500000) {
          compressed = { dataUrl: candidate, width: canvas.width, height: canvas.height };
          break;
        }
      }
      scale *= 0.82;
    }
    if (!compressed) throw new Error('Image compress nahi ho saki. Chhoti/clear floor plan image try karein.');
    ({ dataUrl, width, height } = compressed);
  }
  return { dataUrl, width, height, name: file.name || 'floor-plan' };
}
async function selectFloorplanImage(file) {
  if (!file || state.busy) return;
  const serial = ++uploadSerial;
  setUploadNote('');
  try {
    const upload = await prepareUpload(file);
    if (serial !== uploadSerial) return;
    state.upload = upload;
    renderUploadPreview();
  } catch (error) {
    if (serial !== uploadSerial) return;
    clearFloorplanUpload();
    setUploadNote(error.message);
  }
}
function clearFloorplanUpload() {
  uploadSerial++;
  state.upload = null;
  $('landing-image').value = '';
  $('chat-image').value = '';
  setUploadNote('');
  renderUploadPreview();
}
async function analyzeUploadedFloorplan(typed = '') {
  if (state.busy || !state.upload) return;
  if ((state.config?.api_version || 1) < 5) {
    addBubble('error', 'Purana server chal raha hai. Server restart karke page refresh karein; uploaded floor-plan support available nahi.');
    return;
  }
  if (!state.config?.groq) {
    addBubble('error', 'GROQ_API_KEY missing hai. Parent .env mein set karke server restart karein.');
    return;
  }
  const upload = state.upload;
  showStudio();
  addBubble('user', typed ? `${typed}\nFloor plan image: ${upload.name}` : `Floor plan image: ${upload.name}`);
  const extracting = addTyping('Uploaded floor plan ko analyze kiya ja raha hai…');
  const extraction = await job('floorplan', { image: upload.dataUrl }, $('chat-send'));
  extracting.remove();
  if (!extraction) return;
  const converting = addTyping('Extracted room coordinates se 2D map ban raha hai…');
  const result = await job('floorplan-scene', { packet: extraction.packet }, $('chat-send'));
  converting.remove();
  if (!result) return;
  state.scene = result.scene;
  state.edits = {};
  state.history = [];
  state.future = [];
  state.source = 'floorplan';
  state.has3d = false;
  state.fpBaselineScene = clone(result.scene);
  state.fpSelectedId = null;
  state.lastBrief = null;
  state.phase = 'ready';
  updateFloorPlanFloors();
  $('workspace-mode').hidden = false;
  setWorkspaceMode('floorplan');
  clearFloorplanUpload();
  addBubble('ai', result.warnings?.length
    ? `Map tayyar hai; extracted coordinates/dimensions move nahi ki gayin. Warnings:\n• ${result.warnings.join('\n• ')}`
    : 'Map tayyar hai. Extracted room coordinates aur dimensions preserve ki gayi hain; ab 2D map inspect karke 3D visualization bana sakte hain.');
  await validateFloorPlan();
}
for (const [buttonId, inputId] of [['landing-attach', 'landing-image'], ['chat-attach', 'chat-image']]) {
  $(buttonId).onclick = () => $(inputId).click();
  $(inputId).onchange = event => selectFloorplanImage(event.target.files?.[0]);
}
document.querySelectorAll('[data-remove-upload]').forEach(button => button.onclick = clearFloorplanUpload);
document.querySelectorAll('#workspace-mode button').forEach(button => {
  button.onclick = () => setWorkspaceMode(button.dataset.workspace);
});
const rotateFloorPlanSelection = delta => {
  const active = floorPlanLayout();
  const item = (active?.layout.furniture || []).find(candidate => candidate.id === state.fpSelectedId);
  if (!item) return;
  item.rotation_deg = ((item.rotation_deg + delta) % 360 + 360) % 360;
  dirty();
  drawFloorPlan();
  validateFloorPlan();
};
$('floorplan-floor').onchange = () => {
  state.fpSelectedId = null;
  drawFloorPlan();
  validateFloorPlan();
};
$('fp-rot-left').onclick = () => rotateFloorPlanSelection(-90);
$('fp-rot-right').onclick = () => rotateFloorPlanSelection(90);
$('fp-reset').onclick = () => {
  if (!state.fpBaselineScene) return;
  state.scene = clone(state.fpBaselineScene);
  state.fpSelectedId = null;
  dirty();
  drawFloorPlan();
  validateFloorPlan();
};
async function buildFromCurrentScene(button = $('build-from-floorplan')) {
  if (!state.scene || state.busy) return;
  if (!await validateFloorPlan()) {
    notice('Imported geometry invalid hai. Warnings review karein aur original floor plan ko correct karke dobara upload karein; scene ko automatically move nahi kiya gaya.', true, true);
    return;
  }
  const typing = addTyping('Floor map se 3D visualization ban rahi hai…');
  const result = await job('build', { scene: state.scene, edits: {} }, button);
  typing.remove();
  if (!result) return;
  await adoptScene(result, true);
  state.phase = 'ready';
  addBubble('ai', '3D Visualization ready hai! 2D Floor Map par wapas ja kar furniture adjust kar sakte hain.');
}
$('build-from-floorplan').onclick = () => buildFromCurrentScene();
function addLayoutSuggestions(message, { showRecommended = true } = {}) {
  document.querySelectorAll('.chat-msg.ai').forEach(existing => {
    if (existing.querySelector('.layout-suggestions')) existing.remove();
  });
  const card = document.createElement('div');
  card.className = 'layout-suggestions';
  const heading = document.createElement('strong');
  heading.textContent = 'Is layout ko fit karne ke liye aap kya prefer karenge?';
  const explanation = document.createElement('p');
  explanation.textContent = 'Requested requirements ko khud se kam nahi karunga. Planner se locally verified change chunein; build se pehle updated brief confirm karenge.';
  const detail = document.createElement('p');
  detail.className = 'suggestion-detail';
  detail.textContent = message?.includes('Parking/park do not fit the supplied plot')
    ? 'Requested outdoor features ko jagah dene ke liye plot bara hona chahiye. Recommended option exact valid plot locally calculate karega; building aur rooms same rahenge.'
    : message;
  const options = document.createElement('div');
  options.className = 'suggestion-options';
  const choices = [
    ['A', 'Required area barhayein', 'Click karein: verified building/plot width × depth dikhaya jayega.', null],
    ['B', 'Minimum sizes adjust karein', 'Footprint same rakhein; sirf meri batayi hui rooms ki minimums revise karein.', 'Keep the current footprint, rooms, and L-shaped layout. Ask me which specific room minimum_area or minimum_width values I want to reduce; do not reduce any minimum without my explicit values.'],
    ['C', 'Layout alternative dekhein', 'Room sizes rakhein; courtyard orientation ya building shape ka alternative suggest karein.', 'Keep all required rooms and minimum sizes. Propose a different feasible building shape or courtyard orientation within the current footprint, and explain any trade-off before asking me to confirm. Do not silently change room requirements.']
  ].filter(([letter]) => showRecommended || letter !== 'A');
  for (const [letter, title, caption, prompt] of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `suggestion-option${letter === 'A' ? ' recommended' : ''}`;
    const key = document.createElement('span');
    key.className = 'suggestion-key';
    key.textContent = letter;
    const copy = document.createElement('span');
    copy.className = 'suggestion-copy';
    const label = document.createElement('strong');
    label.textContent = `${title}${letter === 'A' ? ' · Recommended' : ''}`;
    const sub = document.createElement('small');
    sub.textContent = caption;
    copy.append(label, sub);
    button.append(key, copy);
    button.onclick = () => {
      button.disabled = true;
      options.querySelectorAll('button').forEach(item => item.disabled = true);
      if (letter === 'A') {
        requestLocalLayoutSuggestion();
      } else {
        submitPrompt(prompt);
      }
    };
    options.append(button);
  }
  const custom = document.createElement('button');
  custom.type = 'button';
  custom.className = 'suggestion-custom';
  custom.textContent = 'D  Apna solution type karein';
  custom.onclick = () => {
    $('chat-input').placeholder = 'Apni preferred footprint ya room size changes likhein…';
    $('chat-input').focus();
  };
  options.append(custom);
  card.append(heading, explanation, detail, options);
  addBubble('ai', card);
}
async function requestLocalLayoutSuggestion(briefOverride = null, allowBusy = false) {
  const brief = briefOverride || state.pendingBrief;
  const previous = state.pendingPrevious;
  if (!brief || (state.busy && !allowBusy)) return;
  setBusy(true, $('chat-send'));
  const typing = addTyping('Local planner requirements preserve karke option verify kar raha hai…');
  try {
    const result = await runJob('suggest-layout', { brief, previous });
    typing.remove();
    if (result.status !== 'complete' || !result.packet?.brief) {
      state.phase = 'clarify';
      addLayoutSuggestions(
        result.message || 'Local planner ne supported envelope range mein verified option nahi paya. Room sizes ya outdoor requirements change nahi kiye gaye.',
        { showRecommended: false }
      );
      return;
    }
    state.pendingBrief = result.packet.brief;
    state.pendingPrevious = previous || null;
    state.phase = 'awaiting_confirm';
    addInterpretation(result.packet, previous);
  } catch (error) {
    typing.remove();
    state.phase = 'clarify';
    addBubble('error', error.message || 'Local layout suggestion failed.');
  } finally {
    setBusy(false);
  }
}
async function runJob(kind, payload, onStatus) {
  const created = await api('/api/' + kind, payload);
  for (; ;) {
    await new Promise(r => setTimeout(r, 1200));
    const result = await (await fetch('/api/jobs/' + created.id)).json();
    if (onStatus) onStatus(result);
    $('status').textContent = result.message || result.status;
    if (['complete', 'failed', 'needs_input'].includes(result.status)) return result;
  }
}
async function adoptScene(result, preserveFloorPlanBaseline = false) {
  state.source = 'groq';
  state.scene = result.scene;
  state.edits = {};
  state.history = [];
  state.future = [];
  state.base = '/output/' + result.id;
  state.view = 'exterior';
  state.floor = 'all';
  state.has3d = true;
  state.workspaceMode = '3d';
  state.fpSelectedId = null;
  if (!preserveFloorPlanBaseline || !state.fpBaselineScene) state.fpBaselineScene = clone(state.scene);
  updateFloorPlanFloors();
  setWorkspaceMode('3d');
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === 'exterior'));
  await loadModel();
  dirty();
}
async function interpretPrompt(prompt, previous) {
  if (state.busy) return;
  if (!state.config) {
    addBubble('error', 'Local backend unavailable. Server start karke page refresh karein.');
    return;
  }
  if ((state.config.api_version || 1) < 2) {
    addBubble('error', 'Server purana chal raha hai. Us terminal mein Ctrl+C karke `./realistic-studio/run.sh --port 8504` chalayein, phir page refresh karein.');
    return;
  }
  if (!state.config.groq) {
    addBubble('error', 'GROQ_API_KEY missing hai. Parent .env mein set karke server restart karein.');
    return;
  }
  state.lastPrompt = prompt;
  state.pendingPrompt = prompt;
  state.pendingPrevious = previous || null;
  state.pendingBrief = null;
  state.phase = 'interpreting';
  setBusy(true, $('chat-send'));
  const typing = addTyping(previous ? 'Changes samajh raha hoon…' : 'Requirements padh raha hoon…');
  try {
    const result = await runJob('interpret', {
      prompt,
      previous: previous || null,
      language_hint: "Ignore any earlier language rule. Write the reply message in the same language and script as the user's latest requirements."
    });
    typing.remove();
    if (result.status === 'needs_input') {
      state.phase = 'clarify';
      addBubble('ai', result.message || 'Mazeed tafseel chahiye.');
      return;
    }
    if (result.status !== 'complete') {
      state.phase = state.scene ? 'ready' : 'landing';
      addBubble('error', result.message || 'AI interpretation failed.');
      return;
    }
    state.pendingBrief = result.packet?.brief || null;
    state.phase = state.pendingBrief ? 'awaiting_confirm' : 'clarify';
    addInterpretation(result.packet, previous);
  } catch (e) {
    typing.remove();
    state.phase = state.scene ? 'ready' : 'landing';
    addBubble('error', e.message);
  } finally {
    setBusy(false);
  }
}
async function confirmBuild(brief, previous, button) {
  if (state.busy) return;
  addBubble('user', previous ? 'Haan, changes apply karo.' : 'Haan, start kardo.');
  state.phase = 'building';
  state.pendingBrief = null;
  setBusy(true, button);
  const typing = addTyping('Design build ho rahi hai — Blender model bana raha hai…');
  try {
    const result = await runJob('build-brief', { brief, previous: previous || null });
    typing.remove();
    if (result.status !== 'complete') {
      if (needsLayoutSuggestion(result.message)) {
        state.phase = 'clarify';
        state.pendingBrief = brief;
        state.pendingPrevious = previous || null;
        addLayoutSuggestions(result.message);
        return;
      }
      state.phase = 'awaiting_confirm';
      state.pendingBrief = brief;
      state.pendingPrevious = previous || null;
      addBubble('error', result.message || 'Build failed.');
      return;
    }
    await adoptScene(result);
    state.lastBrief = clone(brief);
    state.phase = 'ready';
    state.pendingPrevious = null;
    const completion = document.createElement('div');
    completion.className = 'design-completion';
    completion.append(
      designExplanation(state.scene, state.lastBrief),
      document.createTextNode(previous ? 'Changes apply ho gaye. Aur koi tabdeeli? Chat mein likhein.' : 'Design ready hai! Ab chat mein changes likh sakte hain.')
    );
    addBubble('ai', completion);
  } catch (e) {
    typing.remove();
    state.phase = 'awaiting_confirm';
    state.pendingBrief = brief;
    state.pendingPrevious = previous || null;
    addBubble('error', e.message);
  } finally {
    setBusy(false);
  }
}
async function submitPrompt(text) {
  if (!text || state.busy) return;
  showStudio();
  addBubble('user', text);
  if (state.pendingBrief) {
    const combined = state.pendingPrompt ? `${state.pendingPrompt}\nAdditional requirements: ${text}` : text;
    await interpretPrompt(combined, state.pendingPrevious);
  } else if (state.phase === 'editing') {
    await interpretPrompt(text, state.pendingPrevious);
  } else if (state.phase === 'clarify') {
    const combined = state.pendingPrompt ? `${state.pendingPrompt}\nClarification: ${text}` : text;
    await interpretPrompt(combined, state.pendingPrevious);
  } else if (state.scene && state.phase === 'ready') {
    await interpretPrompt(text, state.scene);
  } else {
    await interpretPrompt(text, state.pendingPrevious || null);
  }
}
async function demo() {
  if (state.busy) return;
  showStudio();
  state.busy = true;
  addBubble('system', 'Example residence load ho rahi hai (koi AI call nahi)…');
  try {
    state.scene = await(await fetch('/api/demo')).json();
    state.edits = {};
    state.history = [];
    state.future = [];
    state.source = 'example';
    state.base = '/output/example';
    state.view = 'exterior';
    state.floor = 'all';
    state.has3d = true;
    state.workspaceMode = '3d';
    state.fpBaselineScene = clone(state.scene);
    state.fpSelectedId = null;
    updateFloorPlanFloors();
    setWorkspaceMode('3d');
    document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === 'exterior'));
    await loadModel();
    state.dirty = false;
    $('dirty').style.color = '#69736b';
    state.phase = 'ready';
    state.pendingBrief = null;
    state.pendingPrevious = null;
    state.lastBrief = null;
    const completion = document.createElement('div');
    completion.className = 'design-completion';
    completion.append(designExplanation(state.scene, null), document.createTextNode('Ye example residence load ho gayi hai. Ab aap chat mein changes likh sakte hain.'));
    addBubble('ai', completion);
  } catch (e) {
    addBubble('error', e.message);
  } finally {
    state.busy = false;
  }
}
$('prompt-form').onsubmit = e => {
  e.preventDefault();
  const text = $('landing-prompt').value.trim();
  if (state.upload) {
    $('landing-prompt').value = '';
    analyzeUploadedFloorplan(text);
    return;
  }
  if (!text) return;
  $('landing-prompt').value = '';
  submitPrompt(text);
};
$('load-example').onclick = () => demo();
$('chat-form').onsubmit = e => {
  e.preventDefault();
  const text = $('chat-input').value.trim();
  if (state.upload) {
    $('chat-input').value = '';
    analyzeUploadedFloorplan(text);
    return;
  }
  if (!text) return;
  $('chat-input').value = '';
  submitPrompt(text);
};
$('chat-input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('chat-form').requestSubmit();
  }
});
$('views').onclick = e => {
  const b = e.target.closest('[data-view]');
  if (! b || ! state.scene || state.busy) return;
  state.view = b.dataset.view;
  $('ceilings-view').checked = false;
  state.floor = state.view === 'exterior' ? 'all': state.floor === 'all' ? '0': state.floor;
  document.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('active', x === b));
  loadModel({
    fit: false
  });
};
$('shading').onclick = e => {
  const b = e.target.closest('[data-mode]');
  if (b) setShading(b.dataset.mode);
};
$('tools').addEventListener('click', e => {
  const b = e.target.closest('[data-tool]');
  if (b) setTool(b.dataset.tool);
});
$('search').oninput = drawOutliner;
$('fit').onclick = frameScene;
$('undo').onclick = undo;
$('redo').onclick = redo;
$('reset-object').onclick =() => {
  if (! state.selected) return;
  pushHistory();
  delete state.edits[state.selected.userData.entity];
  refreshHistory();
};
$('color').onchange = e => {
  if (! state.selected) return;
  pushHistory();
  const id = state.selected.userData.entity;
  state.edits[id] = {
    ...(state.edits[id] || {}),
    color: e.target.value
  };
  refreshHistory();
};
$('snap').onchange = e => {
  gizmo.setTranslationSnap(e.target.checked ? .1: null);
  gizmo.setRotationSnap(e.target.checked ? THREE.MathUtils.degToRad(5): null);
  gizmo.setScaleSnap(e.target.checked ? .05: null);
};
$('grid').onchange = e => {
  grid.visible = axes.visible = e.target.checked;
};
$('edges').onchange = rebuildEdges;
$('shadows').onchange =() => setShading(state.mode);
$('exposure').oninput = e => {
  renderer.toneMappingExposure = Number(e.target.value);
  $('exposure-value').textContent = Number(e.target.value).toFixed(2);
};
$('sun').oninput = e => {
  renderer.shadowMap.needsUpdate = true;
  const angle = Number(e.target.value) * Math.PI / 180;
  sun.position.set(controls.target.x + Math.cos(angle) * 20, 22, controls.target.z + Math.sin(angle) * 20);
  $('sun-value').textContent = e.target.value + '°';
};
document.querySelectorAll('[data-camera]').forEach(b => b.onclick =() => {
  if (! model) return;
  const c = controls.target.clone(),
  d = Math.max(state.scene.width, state.scene.depth) * 1.6;
  const positions = {
    top: [0, d, .001],
    front: [0, 2, d],
    right: [d, 2, 0],
    perspective: [d * .7, d * .5, d * .7]
  };
  camera.position.copy(c).add(new THREE.Vector3(... positions[b.dataset.camera]));
  controls.update();
});
function download(data, name, type) {
  const a = document.createElement('a'),
  url = URL.createObjectURL(new Blob([data], {
    type
  }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
$('save').onclick =() => {
  if (! state.scene) {
    notice('Load or generate a design first.', true);
    return;
  }
  download(JSON.stringify({
    version: 1,
    scene: state.scene,
    edits: state.edits,
    prompt: state.lastPrompt
  }, null, 2), 'form-project.json', 'application/json');
  state.dirty = false;
  $('dirty').style.color = '#69736b';
  notice('Project saved, including your object edits.');
};
$('open').onclick =() => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  if (! file) return;
  try {
    if (file.size > 2000000) throw new Error('Project file exceeds 2 MB.');
    const p = JSON.parse(await file.text());
    if (p.version !== 1 || ! p.scene) throw new Error('Unsupported project file.');
    const result = await job('build', {
      scene: p.scene,
      edits: p.edits || {}
    }, $('open'));
    if (result) {
      state.source='project';
      state.scene = result.scene;
      state.edits = result.edits;
      state.history =[];
      state.future =[];
      state.base = '/output/' + result.id;
      state.has3d = true;
      state.workspaceMode = '3d';
      state.fpBaselineScene = clone(result.scene);
      state.fpSelectedId = null;
      updateFloorPlanFloors();
      setWorkspaceMode('3d');
      if (typeof p.prompt === 'string') state.lastPrompt = p.prompt;
      showStudio();
      state.phase = 'ready';
      addBubble('system', 'Saved project restore ho gaya.');
      await loadModel();
      notice('Project restored.');
    }
  } catch (e) {
    notice(e.message, true);
  } finally {
    $('file').value = '';
  }
};
async function exportProject(extension) {
  if (! state.scene) {
    notice('Load or generate a design first.', true);
    return;
  }
  const result = await job('build', {
    scene: state.scene,
    edits: state.edits
  }, $(extension === 'glb' ? 'export-glb': 'export-blend'));
  if (result) {
    const a = document.createElement('a');
    a.href = `/output/${result.id}/${extension==='glb'?state.view+'.glb':'design.blend'}`;
    a.download = extension === 'glb' ? `residence-${state.view}.glb`: 'residence.blend';
    a.click();
    notice('Export includes current object edits.');
  }
}
$('export-glb').onclick =() => exportProject('glb');
$('export-blend').onclick =() => exportProject('blend');
$('screenshot').onclick =() => {
  gizmo.getHelper().visible = false;
  selectionBox.visible = false;
  renderer.render(world, camera);
  const a = document.createElement('a');
  a.href = renderer.domElement.toDataURL('image/png');
  a.download = 'form-viewport.png';
  a.click();
  gizmo.getHelper().visible = true;
  updateSelectionBox();
};
$('render').onclick = async() => {
  if ($('construction-view').value !== 'finished' || $('electrical-view').checked || ['cold','hot','drain'].some(k => $(k+'-view').checked)) {
    notice('Use Viewport screenshot for concept service/construction views. Switch off service layers and select Finished architecture for a Cycles render.', true);
    return;
  }
  if (! state.scene) {
    notice('Load or generate a design first.', true);
    return;
  }
  notice('Rendering a 1200 × 900 image in Blender Cycles. This can take a few minutes.', false, true);
  const result = await job('render', {
    scene: state.scene,
    edits: state.edits,
    view: state.view,
    presentation: {
      floor: state.floor,
      ceilings: $('ceilings-view').checked,
      camera: camera.position.toArray(),
      target: controls.target.toArray(),
      sun: sun.position.toArray(),
      exposure: Number($('exposure').value)
    }
  }, $('render'));
  if (result) {
    $('notice').hidden = true;
    $('render-image').src = result.render;
    $('download-render').href = result.render;
    $('render-dialog').showModal();
  }
};
$('close-dialog').onclick =() => $('render-dialog').close();
window.addEventListener('keydown', e => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) || $('render-dialog').open) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? redo(): undo();
    return;
  }
  if (e.key === 'Escape') {
    select(null);
    setTool('select');
  }
  const tools = {
    q: 'select',
    g: 'translate',
    r: 'rotate',
    s: 'scale'
  };
  if (tools[e.key.toLowerCase()]) {
    e.preventDefault();
    setTool(tools[e.key.toLowerCase()]);
  }
  if (e.key.toLowerCase() === 'f') frameScene();
});
window.addEventListener('beforeunload', e => {
  if (state.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
new ResizeObserver(() => {
  const w = viewport.clientWidth,
  h = viewport.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe(viewport);
let lastFrame = 0;
renderer.setAnimationLoop(time => {
  if (time - lastFrame < 1000 / 30) return;
  lastFrame = time;
  controls.update();
  if (state.selected) updateSelectionBox();
  if (edgeGroup?.visible && model) {
    let i = 0;
    model.traverse(o => {
      if (o.isMesh && edgeGroup.children[i]) {
        o.updateWorldMatrix(true, false);
        edgeGroup.children[i].visible = editable(o)?.visible !== false;
        edgeGroup.children[i ++].matrix.copy(o.matrixWorld);
      }
    });
  }
  renderer.render(world, camera);
});
try {
  state.config = await(await fetch('/api/config')).json();
  const fresh = (state.config.api_version || 1) >= 5;
  $('connection').textContent = fresh
    ? `${state.config.groq?'● Groq key loaded':'○ Groq key missing'} · ${state.config.blender?'Blender ready':'Blender missing'}`
    : '○ Purana server chal raha hai — terminal mein restart karein';
} catch (e) {
  $('connection').textContent = '○ Local backend unavailable';
  notice('Local backend unavailable: ' + e.message, true, true);
}
