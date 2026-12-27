export type Scene = {
  title?: string;
  width: number;
  depth: number;
  storeys?: number;
  shape?: string;
  courtyard_corner?: string;
  rooms?: Record<string, unknown>[];
  furniture?: Record<string, unknown>[];
  openings?: Record<string, unknown>[];
  upper_floors?: {
    level: number;
    name?: string;
    elevation?: number;
    rooms?: Record<string, unknown>[];
    furniture?: Record<string, unknown>[];
    openings?: Record<string, unknown>[];
    [key: string]: unknown;
  }[];
  site?: Record<string, unknown>;
  architecture?: Record<string, unknown>;
  materials?: Record<string, { finish?: string }>;
  [key: string]: unknown;
};

export type SceneEdit = {
  position?: number[];
  rotation?: number[];
  scale?: number[];
  color?: string;
};

export type Edits = Record<string, SceneEdit>;

export type StudioConfig = {
  token: string;
  groq: boolean;
  blender: boolean;
  model: string;
  api_version: number;
  features?: string[];
};

export type JobResult = {
  id: string;
  kind: string;
  status: "queued" | "running" | "complete" | "failed" | "needs_input";
  message?: string;
  scene?: Scene;
  edits?: Edits;
  packet?: Record<string, unknown>;
  warnings?: string[];
  render?: string;
};

export type UploadImage = {
  dataUrl: string;
  width: number;
  height: number;
  name: string;
};

export type Brief = Record<string, any>;

export type ClarificationOption = {
  label: string;
  value: string;
  detail?: string | null;
  recommended: boolean;
};

export type ClarificationQuestion = {
  id: string;
  label: string;
  question?: string;
  kind: "number" | "text";
  unit?: string | null;
  options: ClarificationOption[];
  allow_custom: boolean;
};

export type Packet = {
  ready?: boolean;
  message?: string;
  brief?: Brief;
  assumptions?: string[];
  unsupported?: string[];
  questions?: ClarificationQuestion[];
  [key: string]: unknown;
};

export type SelectionInfo = {
  entity: string;
  name: string;
  type: string;
  color: string;
  position: number[];
  rotation: number[];
  scale: number[];
};

export type OutlinerItem = {
  entity: string;
  name: string;
  category: string;
  visible: boolean;
};

export type LayerSettings = {
  electrical: boolean;
  isolate: boolean;
  cold: boolean;
  hot: boolean;
  drain: boolean;
  construction: "finished" | "frame" | "rebar" | "formwork";
  ceilings: boolean;
};

export type ViewMode = "exterior" | "interior" | "cutaway";
export type ShadingMode = "wireframe" | "solid" | "material" | "rendered";
export type ToolMode = "select" | "translate" | "rotate" | "scale";
export type WorkspaceMode = "3d" | "floorplan";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export type ChatMessage =
  | { id: number; role: "user" | "system" | "error"; kind: "text"; text: string }
  | { id: number; role: "ai"; kind: "text"; text: string }
  | { id: number; role: "ai"; kind: "typing"; text: string }
  | { id: number; role: "ai"; kind: "interpretation"; packet: Packet; previous: Scene | null }
  | {
      id: number;
      role: "ai";
      kind: "completion";
      scene: Scene;
      brief: Brief | null;
      text: string;
    }
  | {
      id: number;
      role: "ai";
      kind: "suggestions";
      detail: string;
      showRecommended: boolean;
    }
  | {
      id: number;
      role: "ai";
      kind: "clarification";
      text: string;
      questions: ClarificationQuestion[];
    };

export type NewChatMessage = DistributiveOmit<ChatMessage, "id">;
