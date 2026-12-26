"use client";

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type {
  Edits,
  LayerSettings,
  OutlinerItem,
  Scene,
  SceneEdit,
  SelectionInfo,
  ShadingMode,
  ToolMode,
  ViewMode,
} from "./types";

export type EngineEvents = {
  onSelection: (info: SelectionInfo | null) => void;
  onEdits: (edits: Edits) => void;
  onObjects: (objects: OutlinerItem[], stats: string) => void;
  onStatus: (message: string) => void;
  onDirty: () => void;
  onNotice: (text: string, error?: boolean) => void;
};

type EngineObject = THREE.Object3D & {
  isMesh?: boolean;
  isLineSegments?: boolean;
  material?: THREE.Material | THREE.Material[];
  geometry?: THREE.BufferGeometry;
  userData: Record<string, any>;
};

export type EngineSettings = {
  floor: string;
  view: ViewMode;
  mode: ShadingMode;
  tool: ToolMode;
  layers: LayerSettings;
  grid: boolean;
  edges: boolean;
  shadows: boolean;
  snap: boolean;
  exposure: number;
  sun: number;
};

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const defaultSettings: EngineSettings = {
  floor: "all",
  view: "exterior",
  mode: "rendered",
  tool: "select",
  layers: {
    electrical: false,
    isolate: false,
    cold: false,
    hot: false,
    drain: false,
    construction: "finished",
    ceilings: false,
  },
  grid: true,
  edges: false,
  shadows: true,
  snap: true,
  exposure: 1,
  sun: 35,
};

export class StudioEngine {
  private container: HTMLDivElement;
  private events: EngineEvents;
  private renderer: THREE.WebGLRenderer;
  private world = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private ambient: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private grid: THREE.GridHelper;
  private axes: THREE.AxesHelper;
  private selectionBox: THREE.BoxHelper;
  private gizmo: TransformControls;
  private loader = new GLTFLoader();
  private ray = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private disposed = false;

  private model: THREE.Group | null = null;
  private edgeGroup: THREE.Group | null = null;
  private objects: EngineObject[] = [];
  private selected: EngineObject | null = null;
  private scene: Scene | null = null;
  private edits: Edits = {};
  private history: Edits[] = [];
  private future: Edits[] = [];
  private loadSerial = 0;
  private down: { x: number; y: number } | null = null;
  private dragged = false;
  private lastFrame = 0;

  settings: EngineSettings = clone(defaultSettings);

  constructor(container: HTMLDivElement, events: EngineEvents) {
    this.container = container;
    this.events = events;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.prepend(this.renderer.domElement);

    this.world.background = new THREE.Color("#89949a");
    this.camera = new THREE.PerspectiveCamera(43, 1, 0.05, 500);
    this.camera.position.set(22, 17, 22);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 1;
    this.controls.maxDistance = 130;

    this.ambient = new THREE.HemisphereLight(0xd8e2ea, 0x645c50, 1.0);
    this.world.add(this.ambient);
    this.sun = new THREE.DirectionalLight(0xffefd5, 2.4);
    this.sun.position.set(-8, 20, 10);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.00015;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.camera.left = -24;
    this.sun.shadow.camera.right = 24;
    this.sun.shadow.camera.top = 24;
    this.sun.shadow.camera.bottom = -24;
    this.sun.shadow.camera.near = 0.1;
    this.sun.shadow.camera.far = 90;
    this.world.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight(0xdce8ff, 1);
    this.fill.position.set(12, 8, -12);
    this.world.add(this.fill);

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0xb9c9d7);
    const groundEnv = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      new THREE.MeshBasicMaterial({ color: 0x68705e, side: THREE.DoubleSide }),
    );
    groundEnv.rotation.x = -Math.PI / 2;
    groundEnv.position.y = -5;
    envScene.add(groundEnv);
    for (const [x, y, z, s] of [
      [-7, 9, 6, 5],
      [8, 5, -7, 3],
    ]) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(s, s),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(3, 2.8, 2.5),
          side: THREE.DoubleSide,
        }),
      );
      panel.position.set(x, y, z);
      panel.lookAt(0, 0, 0);
      envScene.add(panel);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTarget = pmrem.fromScene(envScene, 0.06);
    this.world.environment = envTarget.texture;
    pmrem.dispose();

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300),
      new THREE.MeshStandardMaterial({ color: "#707770", roughness: 1 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.23;
    this.ground.receiveShadow = true;
    this.world.add(this.ground);

    this.grid = new THREE.GridHelper(80, 80, 0xb2b7bb, 0x7d888d);
    this.grid.position.y = -0.21;
    const gridMat = this.grid.material as THREE.Material;
    gridMat.opacity = 0.26;
    gridMat.transparent = true;
    gridMat.depthWrite = false;
    this.world.add(this.grid);

    this.axes = new THREE.AxesHelper(3);
    this.axes.position.set(0, 0.04, 0);
    this.world.add(this.axes);

    this.selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0x6ea8fe);
    this.selectionBox.visible = false;
    this.selectionBox.material.depthTest = false;
    this.selectionBox.renderOrder = 10;
    this.world.add(this.selectionBox);

    this.gizmo = new TransformControls(
      this.camera,
      this.renderer.domElement,
    );
    this.gizmo.setSize(0.85);
    this.world.add(this.gizmo.getHelper());
    this.applySnap();

    this.gizmo.addEventListener("dragging-changed", (event: any) => {
      this.controls.enabled = !event.value;
      this.dragged = true;
      if (event.value) this.pushHistory();
      else this.captureSelected();
    });
    this.gizmo.addEventListener("objectChange", () => {
      this.renderer.shadowMap.needsUpdate = true;
      this.emitSelection();
      this.updateSelectionBox();
    });

    this.renderer.domElement.addEventListener("pointerdown", (event) => {
      this.down = { x: event.clientX, y: event.clientY };
      this.dragged = false;
    });
    this.renderer.domElement.addEventListener("pointerup", (event) => {
      if (
        !this.model ||
        !this.down ||
        this.dragged ||
        event.button !== 0 ||
        Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) >
          5
      ) {
        return;
      }
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.ray.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -((event.clientY - rect.top) / rect.height) * 2 + 1,
        ),
        this.camera,
      );
      const hits = this.ray
        .intersectObject(this.model, true)
        .filter(
          (hit) =>
            hit.object.visible &&
            !hit.object.userData.edge &&
            this.editable(hit.object)?.visible,
        );
      this.select(
        hits.length
          ? (this.editable(hits[0].object) as EngineObject | null)
          : null,
      );
    });

    this.resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    });
    this.resizeObserver.observe(container);

    this.renderer.setAnimationLoop((time) => {
      if (this.disposed) return;
      if (time - this.lastFrame < 1000 / 30) return;
      this.lastFrame = time;
      this.controls.update();
      if (this.selected) this.updateSelectionBox();
      if (this.edgeGroup?.visible && this.model) {
        let i = 0;
        this.model.traverse((o) => {
          const mesh = o as EngineObject;
          if (mesh.isMesh && this.edgeGroup?.children[i]) {
            mesh.updateWorldMatrix(true, false);
            const edge = this.edgeGroup.children[i];
            edge.visible = this.editable(mesh)?.visible !== false;
            edge.matrix.copy(mesh.matrixWorld);
            i++;
          }
        });
      }
      this.renderer.render(this.world, this.camera);
    });

    window.addEventListener("resize", this.handleWindowResize);
  }

  private handleWindowResize = () => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.handleWindowResize);
    if (this.model) this.disposeModel(this.model);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  resize() {
    this.handleWindowResize();
  }

  attachTo(container: HTMLDivElement) {
    if (
      this.container === container &&
      this.renderer.domElement.parentElement === container
    ) {
      return;
    }
    this.container = container;
    container.prepend(this.renderer.domElement);
    this.resizeObserver.disconnect();
    this.resizeObserver.observe(container);
    this.resize();
  }

  private editable(o: THREE.Object3D | null): EngineObject | null {
    let current: THREE.Object3D | null = o;
    while (current && current !== this.model) {
      if (current.userData.entity) return current as EngineObject;
      current = current.parent;
    }
    return null;
  }

  private objectMeshes(object: THREE.Object3D, fn: (mesh: EngineObject) => void) {
    object.traverse((o) => {
      const mesh = o as EngineObject;
      if (mesh.isMesh && !mesh.userData.edge) fn(mesh);
    });
  }

  private setTint(object: THREE.Object3D, color: string) {
    this.objectMeshes(object, (o) => {
      const mats = Array.isArray(o.material)
        ? o.material
        : o.material
          ? [o.material]
          : [];
      for (const m of mats) {
        const material = m as THREE.MeshStandardMaterial;
        if (material.color) {
          material.color.set(color);
          material.map = null;
          material.needsUpdate = true;
        }
      }
    });
  }

  private rememberOriginal(object: EngineObject) {
    object.userData.originalTransform = {
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
    };
    this.objectMeshes(object, (o) => {
      const mats = Array.isArray(o.material)
        ? o.material
        : o.material
          ? [o.material]
          : [];
      o.userData.originalMaterials = mats.map((m) => m.clone());
    });
  }

  private restoreMaterials(object: THREE.Object3D) {
    this.objectMeshes(object, (o) => {
      if (o.userData.displayMaterials) {
        const display = Array.isArray(o.userData.displayMaterials)
          ? o.userData.displayMaterials
          : [o.userData.displayMaterials];
        display.forEach((m: THREE.Material) => m.dispose());
        delete o.userData.displayMaterials;
      }
      const old = Array.isArray(o.material)
        ? o.material
        : o.material
          ? [o.material]
          : [];
      old.forEach((m) => m.dispose());
      const originals: THREE.Material[] = o.userData.originalMaterials || [];
      const next = originals.map((m) => m.clone());
      o.material = next.length === 1 ? next[0] : next;
    });
  }

  private pushHistory() {
    this.history.push(clone(this.edits));
    if (this.history.length > 50) this.history.shift();
    this.future = [];
  }

  private refreshHistory() {
    this.applyAllEdits();
    this.emitSelection();
    this.updateSelectionBox();
    this.events.onEdits(clone(this.edits));
    this.events.onDirty();
  }

  undo() {
    if (!this.history.length) return;
    this.future.push(clone(this.edits));
    this.edits = this.history.pop() as Edits;
    this.refreshHistory();
  }

  redo() {
    if (!this.future.length) return;
    this.history.push(clone(this.edits));
    this.edits = this.future.pop() as Edits;
    this.refreshHistory();
  }

  private applyAllEdits() {
    for (const object of this.objects) {
      const base = object.userData.originalTransform;
      const edit: SceneEdit = this.edits[object.userData.entity] || {};
      object.position.fromArray(edit.position || base.position);
      object.rotation.set(...((edit.rotation || base.rotation) as [number, number, number]));
      object.scale.fromArray(edit.scale || base.scale);
      this.restoreMaterials(object);
      if (edit.color) this.setTint(object, edit.color);
    }
    this.applyShading();
  }

  private captureSelected() {
    this.renderer.shadowMap.needsUpdate = true;
    const o = this.selected;
    if (!o) return;
    const prior = this.edits[o.userData.entity] || {};
    this.edits[o.userData.entity] = {
      ...prior,
      position: o.position.toArray(),
      rotation: [o.rotation.x, o.rotation.y, o.rotation.z],
      scale: o.scale.toArray(),
    };
    this.events.onDirty();
    this.emitSelection();
    this.updateSelectionBox();
    this.events.onEdits(clone(this.edits));
  }

  private updateSelectionBox() {
    this.selectionBox.visible = Boolean(this.selected);
    if (this.selected) {
      this.selected.updateWorldMatrix(true, true);
      this.selectionBox.setFromObject(this.selected);
    }
  }

  setTool(tool: ToolMode) {
    this.settings.tool = tool;
    if (tool === "select") this.gizmo.detach();
    else if (this.selected) {
      this.gizmo.setMode(tool);
      this.gizmo.attach(this.selected);
    }
  }

  select(object: EngineObject | null) {
    this.selected = object;
    this.gizmo.detach();
    if (object) {
      if (this.settings.tool !== "select") {
        this.gizmo.setMode(this.settings.tool);
        this.gizmo.attach(object);
      }
    }
    this.emitSelection();
    this.updateSelectionBox();
  }

  private emitSelection() {
    const o = this.selected;
    if (!o) {
      this.events.onSelection(null);
      return;
    }
    let material: THREE.MeshStandardMaterial | null = null;
    this.objectMeshes(o, (mesh) => {
      if (material) return;
      const actual = mesh.userData.displayMaterials || mesh.material;
      const mat = Array.isArray(actual) ? actual[0] : actual;
      if (mat?.color) material = mat as THREE.MeshStandardMaterial;
    });
    const info: SelectionInfo = {
      entity: o.userData.entity,
      name: o.userData.displayName || o.name,
      type: o.userData.category || "Editable scene object",
      color: material
        ? `#${(material as THREE.MeshStandardMaterial).color.getHexString()}`
        : "#aebdd2",
      position: o.position.toArray(),
      rotation: [
        THREE.MathUtils.radToDeg(o.rotation.x),
        THREE.MathUtils.radToDeg(o.rotation.y),
        THREE.MathUtils.radToDeg(o.rotation.z),
      ],
      scale: o.scale.toArray(),
    };
    this.events.onSelection(info);
  }

  selectEntity(entity: string) {
    const object = this.objects.find((o) => o.userData.entity === entity);
    this.select(object || null);
  }

  setTransformField(field: "position" | "rotation" | "scale", index: number, value: number) {
    const o = this.selected;
    if (!o) return;
    if (
      !Number.isFinite(value) ||
      Math.abs(value) > 500 ||
      (field === "scale" && (value < 0.05 || value > 20))
    ) {
      this.emitSelection();
      return;
    }
    const next = field === "rotation" ? THREE.MathUtils.degToRad(value) : value;
    const axes = ["x", "y", "z"] as const;
    const actual = (o[field] as unknown as Record<string, number>)[axes[index]];
    if (Math.abs(actual - next) < 0.000001) {
      this.emitSelection();
      return;
    }
    this.pushHistory();
    o[field][axes[index]] = next;
    this.captureSelected();
  }

  setColor(color: string) {
    if (!this.selected) return;
    this.pushHistory();
    const id = this.selected.userData.entity;
    this.edits[id] = { ...(this.edits[id] || {}), color };
    this.refreshHistory();
  }

  resetSelected() {
    if (!this.selected) return;
    this.pushHistory();
    delete this.edits[this.selected.userData.entity];
    this.refreshHistory();
  }

  getEdits(): Edits {
    return clone(this.edits);
  }

  setSnap(enabled: boolean) {
    this.settings.snap = enabled;
    this.applySnap();
  }

  private applySnap() {
    this.gizmo.setTranslationSnap(this.settings.snap ? 0.1 : null);
    this.gizmo.setRotationSnap(
      this.settings.snap ? THREE.MathUtils.degToRad(5) : null,
    );
    this.gizmo.setScaleSnap(this.settings.snap ? 0.05 : null);
  }

  setGrid(visible: boolean) {
    this.settings.grid = visible;
    this.grid.visible = visible;
    this.axes.visible = visible;
  }

  setEdges(visible: boolean) {
    this.settings.edges = visible;
    this.rebuildEdges();
  }

  setShadows(visible: boolean) {
    this.settings.shadows = visible;
    this.applyShading();
  }

  setExposure(value: number) {
    this.settings.exposure = value;
    this.renderer.toneMappingExposure = value;
  }

  setSun(angleDeg: number) {
    this.settings.sun = angleDeg;
    this.renderer.shadowMap.needsUpdate = true;
    const angle = THREE.MathUtils.degToRad(angleDeg);
    this.sun.position.set(
      this.controls.target.x + Math.cos(angle) * 20,
      22,
      this.controls.target.z + Math.sin(angle) * 20,
    );
  }

  setMode(mode: ShadingMode) {
    this.settings.mode = mode;
    this.applyShading();
  }

  setFloor(floor: string) {
    this.settings.floor = floor;
    this.applyFloorVisibility();
  }

  setLayers(layers: LayerSettings) {
    this.settings.layers = clone(layers);
    this.applyFloorVisibility();
    this.rebuildEdges();
  }

  private applyShading() {
    this.renderer.shadowMap.needsUpdate = true;
    const mode = this.settings.mode;
    if (this.model) {
      this.model.traverse((obj) => {
        const o = obj as EngineObject;
        if (!o.isMesh) return;
        if (o.userData.displayMaterials) {
          const old = Array.isArray(o.material)
            ? o.material
            : o.material
              ? [o.material]
              : [];
          old.forEach((m) => m.dispose());
          o.material = o.userData.displayMaterials;
          delete o.userData.displayMaterials;
        }
        const category = this.editable(o)?.userData.category || "";
        const service = /^(Electrical|Plumbing|Rebar)/.test(category);
        if ((mode === "wireframe" || mode === "solid") && !service) {
          o.userData.displayMaterials = o.material;
          const mat = new THREE.MeshStandardMaterial({
            color: mode === "solid" ? 0xb0b7bd : 0xc4d0d6,
            roughness: 0.8,
            metalness: 0,
            wireframe: mode === "wireframe",
            side: THREE.DoubleSide,
          });
          o.material = mat;
        }
      });
    }
    const rendered = mode === "rendered";
    this.sun.intensity = rendered ? 2.4 : mode === "solid" ? 1.8 : 1.5;
    this.ambient.intensity = rendered ? 1.0 : 1.25;
    this.sun.castShadow =
      (rendered || mode === "solid") && this.settings.shadows;
    (this.ground.material as THREE.MeshStandardMaterial).color.set(
      rendered ? "#707770" : "#303942",
    );
    (this.world.background as THREE.Color).set(
      rendered ? "#89949a" : "#303942",
    );
    (this.world as any).environmentIntensity = mode === "material" ? 1.5 : 1;
    this.renderer.toneMappingExposure = this.settings.exposure;
  }

  private rebuildEdges() {
    if (this.edgeGroup) {
      this.world.remove(this.edgeGroup);
      this.edgeGroup.traverse((o) => {
        const obj = o as EngineObject;
        obj.geometry?.dispose();
        (obj.material as THREE.Material | undefined)?.dispose();
      });
    }
    this.edgeGroup = new THREE.Group();
    if (this.model) {
      this.model.traverse((obj) => {
        const o = obj as EngineObject;
        if (!o.isMesh || !o.geometry) return;
        const edge = new THREE.LineSegments(
          new THREE.EdgesGeometry(o.geometry, 28),
          new THREE.LineBasicMaterial({
            color: 0x232729,
            transparent: true,
            opacity: 0.45,
          }),
        );
        edge.matrixAutoUpdate = false;
        o.updateWorldMatrix(true, false);
        edge.matrix.copy(o.matrixWorld);
        edge.userData.entity = this.editable(o);
        edge.visible = this.editable(o)?.visible !== false;
        this.edgeGroup?.add(edge);
      });
    }
    this.world.add(this.edgeGroup);
    this.edgeGroup.visible = this.settings.edges;
  }

  private disposeModel(root: THREE.Object3D) {
    root.traverse((obj) => {
      const o = obj as EngineObject;
      if (o.isMesh || (o as any).isLineSegments) {
        o.geometry?.dispose();
        const mats = Array.isArray(o.material)
          ? o.material
          : o.material
            ? [o.material]
            : [];
        mats.forEach((m) => {
          if (!m) return;
          for (const value of Object.values(m)) {
            if ((value as THREE.Texture | undefined)?.isTexture) {
              (value as THREE.Texture).dispose();
            }
          }
          m.dispose();
        });
        (o.userData.originalMaterials as THREE.Material[] | undefined)?.forEach(
          (m) => m.dispose(),
        );
      }
    });
  }

  private applyFloorVisibility() {
    this.select(null);
    const layers = this.settings.layers;
    const networks = (["cold", "hot", "drain"] as const).filter(
      (key) => layers[key],
    );
    const isolate =
      (layers.electrical || networks.length > 0) && layers.isolate;
    const phase = layers.construction;
    for (const o of this.objects) {
      const category = o.userData.category || "";
      const sameFloor =
        this.settings.floor === "all" ||
        (o.userData.level || 0) === Number(this.settings.floor);
      let visible: boolean;
      if (category.startsWith("Electrical")) visible = layers.electrical;
      else if (category.startsWith("Plumbing "))
        visible = networks.includes(category.slice(9) as "cold" | "hot" | "drain");
      else if (category === "Ceiling")
        visible = phase === "finished" && !isolate && layers.ceilings;
      else if (category.startsWith("Structure ")) visible = phase === "frame";
      else if (category === "Rebar concept") visible = phase === "rebar";
      else if (category === "Formwork concept") visible = phase === "formwork";
      else
        visible =
          phase === "finished" && (!isolate || category === "Floor");
      o.visible = sameFloor && visible;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.emitObjects();
  }

  private emitObjects() {
    const items: OutlinerItem[] = this.objects.map((o) => ({
      entity: o.userData.entity,
      name: o.userData.displayName || o.name,
      category: o.userData.category || "Object",
      visible: o.visible,
    }));
    let tris = 0;
    this.model?.traverse((obj) => {
      const o = obj as EngineObject;
      if (o.isMesh && o.geometry) {
        tris +=
          (o.geometry.index?.count ||
            o.geometry.attributes.position?.count ||
            0) / 3;
      }
    });
    this.events.onObjects(items, Math.round(tris).toLocaleString());
  }

  async loadModel(options: {
    base: string;
    view: ViewMode;
    scene: Scene;
    edits?: Edits;
    source: string;
    fit?: boolean;
    resetEdits?: boolean;
  }): Promise<boolean> {
    const { base, view, scene, fit = true, resetEdits = false } = options;
    void options.source;
    const serial = ++this.loadSerial;
    this.events.onStatus("Loading scene…");
    try {
      const gltf = await this.loader.loadAsync(`${base}/${view}.glb`);
      if (serial !== this.loadSerial) {
        this.disposeModel(gltf.scene);
        return false;
      }
      this.select(null);
      if (this.model) {
        this.world.remove(this.model);
        this.disposeModel(this.model);
      }
      this.model = gltf.scene;
      this.world.add(this.model);
      this.scene = scene;
      this.edits = clone(options.edits || {});
      if (resetEdits) {
        this.history = [];
        this.future = [];
      }
      this.objects = [];
      this.model.traverse((obj) => {
        const o = obj as EngineObject;
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = Array.isArray(o.material)
            ? o.material.map((m) => m.clone())
            : o.material?.clone();
        }
        if (o.userData.entity) this.objects.push(o);
      });
      this.objects.forEach((o, i) => {
        const key = o.userData.source_key || o.userData.entity;
        const category = o.userData.category || "Object";
        const id = String(key).split(":")[1];
        const layout = o.userData.level
          ? (scene.upper_floors || []).find(
              (f) => f.level === o.userData.level,
            )
          : scene;
        const rooms = (layout?.rooms || []) as Record<string, any>[];
        const furniture = (layout?.furniture || []) as Record<string, any>[];
        const room = rooms.find((r) => r.id === id);
        const f = furniture.find((item) => item.id === id);
        o.userData.displayName = room
          ? `${category} / ${room.name}`
          : f
            ? `${f.kind[0].toUpperCase() + f.kind.slice(1)} / ${f.id}`
            : category === "Wall"
              ? `Wall segment / ${i + 1}`
              : category === "Facade"
                ? `Facade / ${id || "Ground"}`
                : `${category} / ${id || "Ground"}`;
        this.rememberOriginal(o);
      });
      this.applyAllEdits();
      this.applyFloorVisibility();
      this.rebuildEdges();
      this.emitObjects();
      if (fit) this.frameScene();
      this.events.onStatus("Scene ready");
      this.events.onEdits(clone(this.edits));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.events.onNotice(`Could not load 3D model: ${message}`, true);
      this.events.onStatus("Model loading failed");
      return false;
    }
  }

  frameScene() {
    if (!this.model) return;
    const box = new THREE.Box3();
    for (const o of this.objects) {
      if (o.visible) box.union(new THREE.Box3().setFromObject(o));
    }
    if (box.isEmpty()) box.setFromObject(this.model);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    center.y = Math.max(center.y, 1);
    this.controls.target.copy(center);
    const halfFov = Math.min(
      THREE.MathUtils.degToRad(this.camera.fov) / 2,
      Math.atan(
        Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) *
          this.camera.aspect,
      ),
    );
    const d = (size.length() / 2 / Math.sin(halfFov)) * 1.04;
    this.camera.position
      .copy(center)
      .add(new THREE.Vector3(0.7, 0.55, 0.85).normalize().multiplyScalar(d));
    this.controls.maxDistance = Math.max(130, d * 3);
    this.camera.far = Math.max(500, d * 10);
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(new THREE.Vector3(-12, 20, 15));
    this.grid.position.x = center.x;
    this.grid.position.z = center.z;
  }

  setCamera(preset: "top" | "front" | "right" | "perspective") {
    if (!this.model || !this.scene) return;
    const c = this.controls.target.clone();
    const d = Math.max(this.scene.width, this.scene.depth) * 1.6;
    const positions: Record<typeof preset, [number, number, number]> = {
      top: [0, d, 0.001],
      front: [0, 2, d],
      right: [d, 2, 0],
      perspective: [d * 0.7, d * 0.5, d * 0.7],
    };
    this.camera.position.copy(c).add(new THREE.Vector3(...positions[preset]));
    this.controls.update();
  }

  focusRoom(room: Record<string, any>, level: number, layout: Record<string, any>) {
    const height = 0.22 + (layout.elevation || 0) + 1.6;
    const contents = ((layout.furniture || []) as Record<string, any>[]).filter(
      (f) => f.room_id === room.id,
    );
    const focus =
      contents.find((f) => f.kind === "bed") ||
      contents.find((f) => f.kind === "sofa") ||
      contents[0];
    const roomX = room.x as number;
    const roomY = room.y as number;
    const roomW = room.width as number;
    const roomD = room.depth as number;
    const tx = focus?.x ?? roomX + roomW / 2;
    const ty = focus?.y ?? roomY + roomD / 2;
    const candidates = [
      [roomX + 0.5, roomY + 0.5],
      [roomX + roomW - 0.5, roomY + 0.5],
      [roomX + 0.5, roomY + roomD - 0.5],
      [roomX + roomW - 0.5, roomY + roomD - 0.5],
    ];
    const clear = candidates.filter(([x, y]) =>
      contents.every((f) => {
        const rotated = Math.abs(f.rotation_deg % 180) > 45;
        const w = rotated ? f.depth : f.width;
        const d = rotated ? f.width : f.depth;
        return (
          Math.abs(x - f.x) > w / 2 + 0.15 ||
          Math.abs(y - f.y) > d / 2 + 0.15
        );
      }),
    );
    const position = (clear.length ? clear : candidates).sort(
      (a, b) =>
        Math.hypot(b[0] - tx, b[1] - ty) - Math.hypot(a[0] - tx, a[1] - ty),
    )[0];
    this.camera.position.set(position[0], height, -position[1]);
    this.controls.target.set(
      tx,
      focus ? height - 0.85 : height - 0.15,
      -ty,
    );
    this.controls.minDistance = 0.1;
    this.controls.update();
    void level;
  }

  screenshot(): string {
    this.gizmo.getHelper().visible = false;
    this.selectionBox.visible = false;
    this.renderer.render(this.world, this.camera);
    const data = this.renderer.domElement.toDataURL("image/png");
    this.gizmo.getHelper().visible = true;
    this.updateSelectionBox();
    return data;
  }

  getCameraState() {
    return {
      camera: this.camera.position.toArray(),
      target: this.controls.target.toArray(),
      sun: this.sun.position.toArray(),
      exposure: this.settings.exposure,
    };
  }
}
