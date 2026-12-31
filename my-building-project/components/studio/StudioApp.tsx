"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { requireLogin } from "@/lib/studio/session";
import { StudioEngine, type EngineSettings } from "@/lib/studio/engine";
import { api, fetchBoq, fetchBoqCsv, runJob } from "@/lib/studio/api";
import { prepareUpload } from "@/lib/studio/upload";
import type {
  Brief,
  ChatMessage,
  Edits,
  JobResult,
  LayerSettings,
  OutlinerItem,
  NewChatMessage,
  Packet,
  Scene,
  SelectionInfo,
  ShadingMode,
  StudioConfig,
  ToolMode,
  UploadImage,
  ViewMode,
  WorkspaceMode,
} from "@/lib/studio/types";
import { useRefState } from "@/hooks/studio/useRefState";
import Header from "./Header";
import Landing from "./Landing";
import ChatPanel from "./ChatPanel";
import Workspace from "./Workspace";
import RightPanel from "./RightPanel";
import RenderDialog from "./RenderDialog";
import BoqDialog, { type BoqReport } from "./BoqDialog";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function downloadBlob(data: BlobPart, name: string, type: string) {
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(new Blob([data], { type }));
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function downloadUrl(url: string, name: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
}

function needsLayoutSuggestion(message?: string) {
  return Boolean(
    message?.includes("Local planner could not fit this brief") ||
      message?.includes("Parking/park do not fit the supplied plot"),
  );
}

export default function StudioApp({
  initialStudio = false,
}: {
  initialStudio?: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<StudioEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const floorValidationSerial = useRef(0);
  const uploadSerial = useRef(0);
  const msgId = useRef(0);

  const [config, setConfig, configRef] = useRefState<StudioConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [studioVisible, setStudioVisible] = useState(initialStudio);
  const [scene, setScene, sceneRef] = useRefState<Scene | null>(null);
  const [, setEdits, editsRef] = useRefState<Edits>({});
  const [source, setSource, sourceRef] = useRefState("example");
  const [base, setBase, baseRef] = useRefState("/output/example");
  const [view, setViewState, viewRef] = useRefState<ViewMode>("exterior");
  const [floor, setFloorState, floorRef] = useRefState("all");
  const [, setPhase, phaseRef] = useRefState<
    | "landing"
    | "interpreting"
    | "awaiting_confirm"
    | "editing"
    | "building"
    | "clarify"
    | "ready"
  >("landing");
  const [busy, setBusy, busyRef] = useRefState(false);
  const [upload, setUpload, uploadRef] = useRefState<UploadImage | null>(null);
  const [uploadNote, setUploadNote] = useState("");
  const [, setPendingBrief, pendingBriefRef] = useRefState<Brief | null>(null);
  const [, setPendingPrevious, pendingPreviousRef] = useRefState<Scene | null>(null);
  const [, setPendingPrompt, pendingPromptRef] = useRefState("");
  const [, setLastPrompt, lastPromptRef] = useRefState("");
  const [messages, setMessages] = useRefState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [chatPlaceholder, setChatPlaceholder] = useState("Message likhein…");
  const [rightOpen, setRightOpen] = useState(true);
  const [status, setStatus] = useRefState("Ready to design");
  const [notice, setNotice] = useRefState<{ text: string; error: boolean } | null>(null);
  const [selectedInfo, setSelectedInfo] = useRefState<SelectionInfo | null>(null);
  const [objects, setObjects] = useRefState<OutlinerItem[]>([]);
  const [stats, setStats] = useRefState("");
  const [search, setSearch] = useState("");
  const [has3d, setHas3d] = useRefState(false);
  const [modelLoaded, setModelLoaded, modelLoadedRef] = useRefState(false);
  const [workspaceMode, setWorkspaceMode] = useRefState<WorkspaceMode>("3d");

  const [shading, setShading] = useState<ShadingMode>("rendered");
  const [tool, setTool] = useRefState<ToolMode>("select");
  const [snap, setSnap] = useState(true);
  const [grid, setGrid] = useState(true);
  const [edges, setEdges] = useState(false);
  const [shadows, setShadows] = useState(true);
  const [exposure, setExposure] = useState(1);
  const [sun, setSun] = useState(35);
  const [electrical, setElectrical] = useState(false);
  const [isolate, setIsolate] = useState(false);
  const [cold, setCold] = useState(false);
  const [hot, setHot] = useState(false);
  const [drain, setDrain] = useState(false);
  const [construction, setConstruction] = useState<
    "finished" | "frame" | "rebar" | "formwork"
  >("finished");
  const [ceilings, setCeilings] = useState(false);
  const [roomCamera, setRoomCamera, roomCameraRef] = useRefState("");

  const [fpBaselineScene, setFpBaselineScene, fpBaselineRef] = useRefState<Scene | null>(null);
  const [fpSceneKey, setFpSceneKey] = useState(0);
  const [fpStatus, setFpStatus] = useState({ text: "Ready", valid: true });
  const [dirty, setDirty, dirtyRef] = useRefState(false);
  const [renderOpen, setRenderOpen] = useState(false);
  const [renderImage, setRenderImage] = useState("");
  const [boqOpen, setBoqOpen] = useState(false);
  const [boqReport, setBoqReport] = useState<BoqReport | null>(null);
  const [boqLoading, setBoqLoading] = useState(false);
  const [boqError, setBoqError] = useState<string | null>(null);
  const [boqDownloading, setBoqDownloading] = useState(false);

  const engineSettingsRef = useRef<{
    grid: boolean;
    edges: boolean;
    shadows: boolean;
    snap: boolean;
    exposure: number;
    sun: number;
    shading: ShadingMode;
    tool: ToolMode;
    layers: LayerSettings;
  }>({
    grid: true,
    edges: false,
    shadows: true,
    snap: true,
    exposure: 1,
    sun: 35,
    shading: "rendered",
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
  });
  engineSettingsRef.current = {
    grid,
    edges,
    shadows,
    snap,
    exposure,
    sun,
    shading,
    tool,
    layers: { electrical, isolate, cold, hot, drain, construction, ceilings },
  };

  const showNotice = useCallback(
    (text: string, error = false, persist = false) => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      setNotice({ text, error });
      if (!persist) {
        noticeTimer.current = setTimeout(
          () => setNotice(null),
          error ? 14000 : 7000,
        );
      }
    },
    [setNotice],
  );

  useEffect(() => {
    const container = viewportRef.current;
    if (!container || engineRef.current) return;
    const engine = new StudioEngine(container, {
      onSelection: setSelectedInfo,
      onEdits: (next) => setEdits(next),
      onObjects: (items, statsValue) => {
        setObjects(items);
        setStats(statsValue);
      },
      onStatus: setStatus,
      onDirty: () => setDirty(true),
      onNotice: showNotice,
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [
    setDirty,
    setEdits,
    setObjects,
    setSelectedInfo,
    setStats,
    setStatus,
    showNotice,
  ]);

  useEffect(() => {
    const container = viewportRef.current;
    const engine = engineRef.current;
    if (!container || !engine) return;
    engine.attachTo(container);
    if (workspaceMode === "3d") engine.resize();
  });

  useEffect(() => {
    if (workspaceMode !== "3d") return;
    const frame = requestAnimationFrame(() => engineRef.current?.resize());
    const timer = window.setTimeout(() => engineRef.current?.resize(), 120);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [workspaceMode]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = (await (
          await fetch("/api/config")
        ).json()) as StudioConfig;
        if (!cancelled) setConfig(result);
      } catch (error) {
        if (!cancelled) {
          setConfigError(error instanceof Error ? error.message : "Unavailable");
          showNotice(
            "Local backend unavailable: " +
              (error instanceof Error ? error.message : String(error)),
            true,
            true,
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setConfig, showNotice]);

  useEffect(() => {
    engineRef.current?.setMode(shading);
  }, [shading]);
  useEffect(() => {
    engineRef.current?.setFloor(floor);
  }, [floor]);
  useEffect(() => {
    engineRef.current?.setLayers({
      electrical,
      isolate,
      cold,
      hot,
      drain,
      construction,
      ceilings,
    });
  }, [electrical, isolate, cold, hot, drain, construction, ceilings]);
  useEffect(() => {
    engineRef.current?.setGrid(grid);
  }, [grid]);
  useEffect(() => {
    engineRef.current?.setEdges(edges);
  }, [edges]);
  useEffect(() => {
    engineRef.current?.setShadows(shadows);
  }, [shadows]);
  useEffect(() => {
    engineRef.current?.setSnap(snap);
  }, [snap]);
  useEffect(() => {
    engineRef.current?.setExposure(exposure);
  }, [exposure]);
  useEffect(() => {
    engineRef.current?.setSun(sun);
  }, [sun]);

  useEffect(() => {
    if (!scene) return;
    if (floor !== "all" && Number(floor) >= (scene.storeys || 1)) {
      setFloorState("all");
    }
  }, [scene, floor, setFloorState]);

  useEffect(() => {
    const level = floor === "all" ? 0 : Number(floor);
    const layout =
      level && scene
        ? scene.upper_floors?.find((item) => item.level === level)
        : scene;
    const rooms = (layout?.rooms || []) as Record<string, any>[];
    const ids = rooms
      .filter((room) => room.kind !== "stairs")
      .map((room) => String(room.id));
    if (!ids.length) {
      if (roomCameraRef.current) setRoomCamera("");
      return;
    }
    if (!ids.includes(roomCameraRef.current)) setRoomCamera(ids[0]);
  }, [scene, floor, roomCameraRef, setRoomCamera]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirtyRef]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const element = document.activeElement;
      if (
        element &&
        ["INPUT", "TEXTAREA"].includes(element.tagName) &&
        !(element as HTMLInputElement).type?.includes("checkbox")
      ) {
        return;
      }
      if (renderOpen) return;
      const engine = engineRef.current;
      if (!engine) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) engine.redo();
        else engine.undo();
        return;
      }
      if (event.key === "Escape") {
        engine.select(null);
        engine.setTool("select");
        setTool("select");
      }
      const tools: Record<string, ToolMode> = {
        q: "select",
        g: "translate",
        r: "rotate",
        s: "scale",
      };
      const nextTool = tools[event.key.toLowerCase()];
      if (nextTool) {
        event.preventDefault();
        engine.setTool(nextTool);
        setTool(nextTool);
      }
      if (event.key.toLowerCase() === "f") engine.frameScene();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [renderOpen, setTool]);

  const addMessage = (message: NewChatMessage) => {
    const id = ++msgId.current;
    setMessages((previous) => [...previous, { ...message, id } as ChatMessage]);
    return id;
  };
  const addBubble = (role: "user" | "system" | "error", text: string) =>
    addMessage({ role, kind: "text", text });
  const addAiText = (text: string) =>
    addMessage({ role: "ai", kind: "text", text });
  const addTyping = (text: string) =>
    addMessage({ role: "ai", kind: "typing", text });
  const removeMessage = (id: number) =>
    setMessages((previous) => previous.filter((message) => message.id !== id));

  const showStudio = () => {
    setStudioVisible(true);
    requestAnimationFrame(() => engineRef.current?.resize());
    setTimeout(() => engineRef.current?.resize(), 80);
  };

  const syncEngine = (
    engine: StudioEngine,
    overrides?: Partial<EngineSettings>,
  ) => {
    const current = engineSettingsRef.current;
    const settings: EngineSettings = {
      floor: floorRef.current,
      view: viewRef.current,
      mode: current.shading,
      tool: current.tool,
      layers: current.layers,
      grid: current.grid,
      edges: current.edges,
      shadows: current.shadows,
      snap: current.snap,
      exposure: current.exposure,
      sun: current.sun,
      ...overrides,
    };
    engine.setGrid(settings.grid);
    engine.setEdges(settings.edges);
    engine.setShadows(settings.shadows);
    engine.setSnap(settings.snap);
    engine.setExposure(settings.exposure);
    engine.setSun(settings.sun);
    engine.setMode(settings.mode);
    engine.setFloor(settings.floor);
    engine.setLayers(settings.layers);
    engine.setTool(settings.tool);
  };

  const load3d = async (options: {
    base: string;
    view: ViewMode;
    scene: Scene;
    edits?: Edits;
    source: string;
    fit?: boolean;
    resetEdits?: boolean;
    floorOverride?: string;
    layersOverride?: Partial<LayerSettings>;
  }) => {
    const engine = engineRef.current;
    const container = viewportRef.current;
    if (engine && container) engine.attachTo(container);
    if (!engine) {
      setModelLoaded(false);
      return false;
    }
    const layers = {
      ...engineSettingsRef.current.layers,
      ...(options.layersOverride || {}),
    };
    syncEngine(engine, {
      floor: options.floorOverride ?? floorRef.current,
      layers,
    });
    const loaded = await engine.loadModel({
      base: options.base,
      view: options.view,
      scene: options.scene,
      edits: options.edits ?? editsRef.current,
      source: options.source,
      fit: options.fit ?? true,
      resetEdits: options.resetEdits ?? false,
    });
    if (loaded) setModelLoaded(true);
    return loaded;
  };

  const runJobFlow = async (kind: string, payload: unknown) =>
    runJob(kind, payload, configRef.current?.token || "", (result) =>
      setStatus(result.message || result.status),
    );

  const jobWithBusy = async (
    kind: string,
    payload: unknown,
  ): Promise<JobResult | null> => {
    if (busyRef.current) return null;
    setBusy(true);
    try {
      const result = await runJob(
        kind,
        payload,
        configRef.current?.token || "",
        (item) => setStatus(item.message || item.status),
        1300,
      );
      if (result.status !== "complete") {
        setStatus(
          result.status === "needs_input"
            ? "Design needs clarification"
            : "Generation failed",
        );
        showNotice(result.message || "Action failed", true, true);
        return null;
      }
      return result;
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : String(error),
        true,
        true,
      );
      setStatus("Action failed");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const validateFloorPlan = async (sceneToValidate: Scene | null = sceneRef.current) => {
    if (!sceneToValidate) return false;
    const serial = ++floorValidationSerial.current;
    try {
      const result = await api<{
        valid: boolean;
        errors?: string[];
      }>(
        "/api/validate-scene",
        { scene: sceneToValidate },
        configRef.current?.token || "",
      );
      if (serial !== floorValidationSerial.current) return result.valid;
      setFpStatus({
        text: result.valid
          ? "Valid layout"
          : result.errors?.[0] || "Invalid placement",
        valid: result.valid,
      });
      return result.valid;
    } catch (error) {
      if (serial === floorValidationSerial.current) {
        setFpStatus({
          text: error instanceof Error ? error.message : "Validation failed",
          valid: false,
        });
      }
      return false;
    }
  };

  const demo = async () => {
    if (busyRef.current) return;
    showStudio();
    setBusy(true);
    addBubble("system", "Example residence load ho rahi hai (koi AI call nahi)…");
    try {
      const demoScene = (await (await fetch("/api/demo")).json()) as Scene;
      setScene(demoScene);
      setEdits({});
      setSource("example");
      setBase("/output/example");
      setViewState("exterior");
      setFloorState("all");
      setHas3d(true);
      setWorkspaceMode("3d");
      setFpBaselineScene(clone(demoScene));
      setFpSceneKey((value) => value + 1);
      setDirty(false);
      setPhase("ready");
      setPendingBrief(null);
      setPendingPrevious(null);
      await load3d({
        base: "/output/example",
        view: "exterior",
        scene: demoScene,
        edits: {},
        source: "example",
        fit: true,
        resetEdits: true,
      });
      addMessage({
        role: "ai",
        kind: "completion",
        scene: demoScene,
        brief: null,
        text: "Ye example residence load ho gayi hai. Ab aap chat mein changes likh sakte hain.",
      });
    } catch (error) {
      addBubble(
        "error",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const adoptScene = async (result: JobResult, preserveBaseline = false) => {
    if (!result.scene) return;
    setSource("groq");
    setScene(result.scene);
    setEdits({});
    setBase(`/output/${result.id}`);
    setViewState("exterior");
    setFloorState("all");
    setHas3d(true);
    setWorkspaceMode("3d");
    setFpSceneKey((value) => value + 1);
    if (!preserveBaseline || !fpBaselineRef.current) {
      setFpBaselineScene(clone(result.scene));
    }
    setModelLoaded(false);
    setDirty(true);
    await load3d({
      base: `/output/${result.id}`,
      view: "exterior",
      scene: result.scene,
      edits: {},
      source: "groq",
      fit: true,
      resetEdits: true,
      floorOverride: "all",
    });
  };

  const interpretPrompt = async (prompt: string, previous: Scene | null) => {
    if (busyRef.current) return;
    if (!configRef.current) {
      addBubble(
        "error",
        "Local backend unavailable. Server start karke page refresh karein.",
      );
      return;
    }
    if ((configRef.current.api_version || 1) < 2) {
      addBubble(
        "error",
        "Server purana chal raha hai. Us terminal mein Ctrl+C karke `./realistic-studio/run.sh --port 8504` chalayein, phir page refresh karein.",
      );
      return;
    }
    if (!configRef.current.groq) {
      addBubble(
        "error",
        "GROQ_API_KEY missing hai. Parent .env mein set karke server restart karein.",
      );
      return;
    }
    setLastPrompt(prompt);
    setPendingPrompt(prompt);
    setPendingPrevious(previous || null);
    setPendingBrief(null);
    setPhase("interpreting");
    setBusy(true);
    let typingId: number | null = addTyping(
      previous ? "Changes samajh raha hoon…" : "Requirements padh raha hoon…",
    );
    try {
      const result = await runJobFlow("interpret", {
        prompt,
        previous: previous || null,
        language_hint:
          "Ignore any earlier language rule. Write the reply message in the same language and script as the user's latest requirements.",
      });
      if (typingId !== null) removeMessage(typingId);
      typingId = null;
      if (result.status === "needs_input") {
        setPhase("clarify");
        const packet = (result.packet || {}) as Packet;
        const questions = Array.isArray(packet.questions)
          ? packet.questions
          : [];
        if (questions.length) {
          const id = ++msgId.current;
          setMessages((previous) => [
            ...previous.filter(
              (item) =>
                item.kind !== "clarification" && item.kind !== "suggestions",
            ),
            {
              id,
              role: "ai",
              kind: "clarification",
              text:
                result.message ||
                packet.message ||
                "Kuch details confirm karein.",
              questions,
            } as ChatMessage,
          ]);
        } else {
          addAiText(result.message || "Mazeed tafseel chahiye.");
        }
        return;
      }
      if (result.status !== "complete") {
        setPhase(sceneRef.current ? "ready" : "landing");
        addBubble("error", result.message || "AI interpretation failed.");
        return;
      }
      const brief = (result.packet as Packet | undefined)?.brief || null;
      setPendingBrief(brief);
      setPhase(brief ? "awaiting_confirm" : "clarify");
      addMessage({
        role: "ai",
        kind: "interpretation",
        packet: (result.packet || {}) as Packet,
        previous,
      });
    } catch (error) {
      if (typingId !== null) removeMessage(typingId);
      setPhase(sceneRef.current ? "ready" : "landing");
      addBubble(
        "error",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const submitPrompt = async (text: string) => {
    if (!text || busyRef.current) return;
    showStudio();
    setChatPlaceholder("Message likhein…");
    addBubble("user", text);
    if (pendingBriefRef.current) {
      const combined = pendingPromptRef.current
        ? `${pendingPromptRef.current}\nAdditional requirements: ${text}`
        : text;
      await interpretPrompt(combined, pendingPreviousRef.current);
    } else if (phaseRef.current === "editing") {
      await interpretPrompt(text, pendingPreviousRef.current);
    } else if (phaseRef.current === "clarify") {
      setMessages((previous) =>
        previous.filter((message) => message.kind !== "clarification"),
      );
      const combined = pendingPromptRef.current
        ? `${pendingPromptRef.current}\nClarification: ${text}`
        : text;
      await interpretPrompt(combined, pendingPreviousRef.current);
    } else if (sceneRef.current && phaseRef.current === "ready") {
      await interpretPrompt(text, sceneRef.current);
    } else {
      await interpretPrompt(text, pendingPreviousRef.current || null);
    }
  };

  const submitClarification = async (
    messageId: number,
    answers: Record<string, string>,
    summary: string,
  ) => {
    if (busyRef.current) return;
    showStudio();
    setChatPlaceholder("Message likhein…");
    const basePrompt = pendingPromptRef.current;
    const combined = basePrompt
      ? `${basePrompt}\nClarification answers:\n${summary}`
      : `Clarification answers:\n${summary}`;
    void answers;
    setMessages((previous) =>
      previous.filter(
        (message) =>
          message.kind !== "clarification" && message.id !== messageId,
      ),
    );
    addBubble("user", summary);
    await interpretPrompt(combined, pendingPreviousRef.current);
  };

  const addLayoutSuggestions = (
    message: string | undefined,
    options: { showRecommended?: boolean } = {},
  ) => {
    const showRecommended = options.showRecommended ?? true;
    const detail = message?.includes(
      "Parking/park do not fit the supplied plot",
    )
      ? "Requested outdoor features ko jagah dene ke liye plot bara hona chahiye. Recommended option exact valid plot locally calculate karega; building aur rooms same rahenge."
      : message || "";
    const id = ++msgId.current;
    setMessages((previous) => [
      ...previous.filter((item) => item.kind !== "suggestions"),
      {
        id,
        role: "ai",
        kind: "suggestions",
        detail,
        showRecommended,
      } as ChatMessage,
    ]);
  };

  const requestLocalLayoutSuggestion = async (
    briefOverride: Brief | null = null,
    allowBusy = false,
  ) => {
    const brief = briefOverride || pendingBriefRef.current;
    const previous = pendingPreviousRef.current;
    if (!brief || (busyRef.current && !allowBusy)) return;
    setBusy(true);
    let typingId: number | null = addTyping(
      "Local planner requirements preserve karke option verify kar raha hai…",
    );
    try {
      const result = await runJobFlow("suggest-layout", { brief, previous });
      if (typingId !== null) removeMessage(typingId);
      typingId = null;
      const packet = result.packet as Packet | undefined;
      if (result.status !== "complete" || !packet?.brief) {
        setPhase("clarify");
        addLayoutSuggestions(
          result.message ||
            "Local planner ne supported envelope range mein verified option nahi paya. Room sizes ya outdoor requirements change nahi kiye gaye.",
          { showRecommended: false },
        );
        return;
      }
      setPendingBrief(packet.brief);
      setPendingPrevious(previous || null);
      setPhase("awaiting_confirm");
      addMessage({
        role: "ai",
        kind: "interpretation",
        packet,
        previous,
      });
    } catch (error) {
      if (typingId !== null) removeMessage(typingId);
      setPhase("clarify");
      addBubble(
        "error",
        error instanceof Error
          ? error.message
          : "Local layout suggestion failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const prepareFloorMap = async (
    brief: Brief,
    previous: Scene | null,
  ) => {
    if (busyRef.current) return;
    addBubble("user", "Pehle 2D Floor Map dikhao.");
    setPendingBrief(brief);
    setPendingPrevious(previous || null);
    setBusy(true);
    const typingId: number | null = addTyping(
      "2D floor map tayyar ho raha hai…",
    );
    let result: JobResult;
    try {
      result = await runJobFlow("plan-brief", {
        brief,
        previous: previous || null,
      });
    } catch (error) {
      if (typingId !== null) removeMessage(typingId);
      setBusy(false);
      showNotice(
        error instanceof Error ? error.message : String(error),
        true,
        true,
      );
      setStatus("Action failed");
      return;
    }
    if (typingId !== null) removeMessage(typingId);
    setBusy(false);
    if (result.status !== "complete" || !result.scene) {
      if (needsLayoutSuggestion(result.message)) {
        setPhase("clarify");
        setPendingBrief(brief);
        setPendingPrevious(previous || null);
        addLayoutSuggestions(result.message);
        return;
      }
      setStatus(
        result.status === "needs_input"
          ? "Design needs clarification"
          : "Generation failed",
      );
      showNotice(result.message || "Action failed", true, true);
      return;
    }
    setScene(result.scene);
    setEdits({});
    setFpBaselineScene(clone(result.scene));
    setFpSceneKey((value) => value + 1);
    setHas3d(Boolean(modelLoadedRef.current));
    setPendingBrief(null);
    setPendingPrevious(null);
    setPhase("ready");
    setWorkspaceMode("floorplan");
    setDirty(true);
    addAiText(
      "2D floor map ready hai. Furniture ko drag karke move karein ya rotate buttons use karein; phir “3D Visualization Banao” dabayein.",
    );
    await validateFloorPlan(result.scene);
  };

  const confirmBuild = async (brief: Brief, previous: Scene | null) => {
    if (busyRef.current) return;
    addBubble(
      "user",
      previous ? "Haan, changes apply karo." : "Haan, start kardo.",
    );
    setPhase("building");
    setPendingBrief(null);
    setBusy(true);
    let typingId: number | null = addTyping(
      "Design build ho rahi hai — Blender model bana raha hai…",
    );
    try {
      const result = await runJobFlow("build-brief", {
        brief,
        previous: previous || null,
      });
      if (typingId !== null) removeMessage(typingId);
      typingId = null;
      if (result.status !== "complete" || !result.scene) {
        if (needsLayoutSuggestion(result.message)) {
          setPhase("clarify");
          setPendingBrief(brief);
          setPendingPrevious(previous || null);
          addLayoutSuggestions(result.message);
          return;
        }
        setPhase("awaiting_confirm");
        setPendingBrief(brief);
        setPendingPrevious(previous || null);
        addBubble("error", result.message || "Build failed.");
        return;
      }
      await adoptScene(result);
      setPhase("ready");
      setPendingPrevious(null);
      addMessage({
        role: "ai",
        kind: "completion",
        scene: result.scene,
        brief: clone(brief),
        text: previous
          ? "Changes apply ho gaye. Aur koi tabdeeli? Chat mein likhein."
          : "Design ready hai! Ab chat mein changes likh sakte hain.",
      });
    } catch (error) {
      if (typingId !== null) removeMessage(typingId);
      setPhase("awaiting_confirm");
      setPendingBrief(brief);
      setPendingPrevious(previous || null);
      addBubble("error", error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const clearFloorplanUpload = () => {
    uploadSerial.current++;
    setUpload(null);
    setUploadNote("");
  };

  const selectFloorplanImage = async (file: File) => {
    if (!file || busyRef.current) return;
    const serial = ++uploadSerial.current;
    setUploadNote("");
    try {
      const result = await prepareUpload(file);
      if (serial !== uploadSerial.current) return;
      setUpload(result);
    } catch (error) {
      if (serial !== uploadSerial.current) return;
      clearFloorplanUpload();
      setUploadNote(error instanceof Error ? error.message : String(error));
    }
  };

  const analyzeUploadedFloorplan = async (typed = "") => {
    if (busyRef.current || !uploadRef.current) return;
    if ((configRef.current?.api_version || 1) < 5) {
      addBubble(
        "error",
        "Purana server chal raha hai. Server restart karke page refresh karein; uploaded floor-plan support available nahi.",
      );
      return;
    }
    if (!configRef.current?.groq) {
      addBubble(
        "error",
        "GROQ_API_KEY missing hai. Parent .env mein set karke server restart karein.",
      );
      return;
    }
    const image = uploadRef.current;
    showStudio();
    addBubble(
      "user",
      typed
        ? `${typed}\nFloor plan image: ${image.name}`
        : `Floor plan image: ${image.name}`,
    );
    const r2sTyping = addTyping(
      "Raster2Seq Docker chal raha hai… live logs backend terminal mein dekhein.",
    );
    const r2sResult = await jobWithBusy("raster2seq", {
      image: image.dataUrl,
      plot_width_ft: 33,
      plot_length_ft: 40,
      use_docker: true,
    });
    removeMessage(r2sTyping);
    if (r2sResult?.status === "complete") {
      addAiText(
        `Raster2Seq complete: ${r2sResult.message || "image.json normalized"}. Details aur full Docker logs backend terminal mein print ho chuke hain.`,
      );
    }
    const rasterPacket = r2sResult?.packet;
    const extracting = addTyping(
      rasterPacket
        ? "Raster2Seq geometry aur OCR labels ko Groq ke saath match kiya ja raha hai…"
        : "Uploaded floor plan ko analyze kiya ja raha hai…",
    );
    const extraction = await jobWithBusy(
      "floorplan",
      rasterPacket
        ? { raster: rasterPacket, note: typed || undefined }
        : { image: image.dataUrl },
    );
    removeMessage(extracting);
    if (!extraction) return;
    const converting = addTyping(
      "Extracted room coordinates se 2D map ban raha hai…",
    );
    const result = await jobWithBusy("floorplan-scene", {
      packet: extraction.packet,
    });
    removeMessage(converting);
    if (!result || !result.scene) return;
    setScene(result.scene);
    setEdits({});
    setSource("floorplan");
    setHas3d(false);
    setFpBaselineScene(clone(result.scene));
    setFpSceneKey((value) => value + 1);
    setPhase("ready");
    setWorkspaceMode("floorplan");
    clearFloorplanUpload();
    addMessage({
      role: "ai",
      kind: "completion",
      scene: result.scene,
      brief: null,
      text: "Floor plan ready hai! Rooms aur doors check karein, Auto-Furnish se furniture/fixtures add karein, ya seedha 3D Visualization banayein.",
    });
    await validateFloorPlan(result.scene);
  };

  const handleLandingSubmit = (text: string) => {
    if (uploadRef.current) {
      void analyzeUploadedFloorplan(text);
      return;
    }
    if (!text) return;
    void submitPrompt(text);
  };

  const handleChatSubmit = (text: string) => {
    if (uploadRef.current) {
      setDraft("");
      void analyzeUploadedFloorplan(text);
      return;
    }
    if (!text) return;
    setDraft("");
    void submitPrompt(text);
  };

  const buildFromCurrentScene = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    const valid = await validateFloorPlan(currentScene);
    if (!valid) {
      showNotice(
        "Imported geometry invalid hai. Warnings review karein aur original floor plan ko correct karke dobara upload karein; scene ko automatically move nahi kiya gaya.",
        true,
        true,
      );
      return;
    }
    const typingId = addTyping(
      "Floor map se 3D visualization ban rahi hai…",
    );
    const result = await jobWithBusy("build", {
      scene: currentScene,
      edits: {},
    });
    removeMessage(typingId);
    if (!result) return;
    await adoptScene(result, true);
    setPhase("ready");
    addAiText(
      "3D Visualization ready hai! 2D Floor Map par wapas ja kar furniture adjust kar sakte hain.",
    );
  };

  const repairFloorPlanWithAI = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    setBusy(true);
    try {
      const response = await api<{
        valid: boolean;
        errors: string[];
        actions: string[];
        scene: Scene;
      }>(
        "/api/repair-floorplan",
        { scene: currentScene },
        configRef.current?.token || "",
      );
      const nextScene = response.scene;
      setScene(nextScene);
      setFpBaselineScene(clone(nextScene));
      setFpSceneKey((value) => value + 1);
      setDirty(true);
      await validateFloorPlan(nextScene);
      const summary =
        response.actions.length > 0
          ? response.actions.join(" · ")
          : "Koi missing door ya invalid opening nahi mila.";
      addAiText(
        response.valid
          ? `Doors & connectivity fix ho gayi (rooms apni jagah same hain)! ${summary}`
          : `Doors update kiye gaye (${summary}), lekin kuch issues abhi baqi hain: ${response.errors[0] || ""}`,
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "Door repair failed.",
        true,
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const autoFurnishFloorPlan = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    setBusy(true);
    try {
      const response = await api<{
        valid: boolean;
        errors: string[];
        added: number;
        scene: Scene;
      }>(
        "/api/auto-furnish",
        { scene: currentScene, replace: false },
        configRef.current?.token || "",
      );
      const nextScene = response.scene;
      setScene(nextScene);
      setFpBaselineScene(clone(nextScene));
      setFpSceneKey((value) => value + 1);
      setDirty(true);
      await validateFloorPlan(nextScene);
      addAiText(
        response.added > 0
          ? `Auto-Furnish complete! ${response.added} items (sofa, TV, bed, kitchen, bathroom fixtures) add ho gaye. Aap drag/rotate karke adjust kar sakte hain.`
          : "Tamam rooms mein furniture pehle se mojood hai ya jagah kam thi.",
      );
    } catch (error) {
      showNotice(
        error instanceof Error ? error.message : "Auto-furnish failed.",
        true,
        true,
      );
    } finally {
      setBusy(false);
    }
  };

  const resetFloorPlan = () => {
    if (!fpBaselineRef.current) return;
    const next = clone(fpBaselineRef.current);
    setScene(next);
    setFpSceneKey((value) => value + 1);
    setDirty(true);
    void validateFloorPlan(next);
  };

  const changeView = async (nextView: ViewMode) => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    setViewState(nextView);
    setCeilings(false);
    const nextFloor =
      nextView === "exterior"
        ? "all"
        : floorRef.current === "all"
          ? "0"
          : floorRef.current;
    setFloorState(nextFloor);
    await load3d({
      base: baseRef.current,
      view: nextView,
      scene: currentScene,
      edits: editsRef.current,
      source: sourceRef.current,
      fit: false,
      floorOverride: nextFloor,
      layersOverride: { ceilings: false },
    });
  };

  const changeFloor = (value: string) => {
    setFloorState(value);
    const engine = engineRef.current;
    if (engine) {
      engine.setFloor(value);
      engine.setEdges(edges);
      engine.frameScene();
    }
  };

  const normalView = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    setElectrical(false);
    setIsolate(false);
    setCold(false);
    setHot(false);
    setDrain(false);
    setConstruction("finished");
    setCeilings(false);
    setFloorState("all");
    setViewState("exterior");
    setExposure(1);
    setShading("rendered");
    await load3d({
      base: baseRef.current,
      view: "exterior",
      scene: currentScene,
      edits: editsRef.current,
      source: sourceRef.current,
      fit: true,
      floorOverride: "all",
      layersOverride: {
        electrical: false,
        isolate: false,
        cold: false,
        hot: false,
        drain: false,
        construction: "finished",
        ceilings: false,
      },
    });
    const engine = engineRef.current;
    if (engine) {
      engine.setExposure(1);
      engine.setMode("rendered");
    }
    showNotice(
      "Normal building view restored. Your design and object edits are preserved.",
    );
  };

  const showServices = () => {
    setElectrical(true);
    setIsolate(true);
    setCold(true);
    setHot(true);
    setDrain(true);
    setConstruction("finished");
    setShading("material");
    const engine = engineRef.current;
    if (engine) {
      engine.setLayers({
        ...engineSettingsRef.current.layers,
        electrical: true,
        isolate: true,
        cold: true,
        hot: true,
        drain: true,
        construction: "finished",
      });
      engine.setMode("material");
      engine.setEdges(edges);
      engine.frameScene();
    }
    if (!objects.some((item) => item.category.startsWith("Plumbing"))) {
      showNotice(
        "This older model needs Rebuild interior + services first.",
        true,
      );
    } else {
      showNotice(
        "Amber/blue: electrical · Cyan: cold water · Red: hot water · Brown: drainage. Concept only.",
      );
    }
  };

  const rebuildInterior = async () => {
    if (!sceneRef.current || busyRef.current) return;
    showNotice(
      "Rebuilding prompt-selected interior, electrical, plumbing and construction concepts. No additional Groq call.",
      false,
      true,
    );
    const result = await jobWithBusy("build", {
      scene: sceneRef.current,
      edits: editsRef.current,
    });
    if (!result || !result.scene) return;
    setBase(`/output/${result.id}`);
    setViewState("interior");
    const nextFloor = floorRef.current === "all" ? "0" : floorRef.current;
    setFloorState(nextFloor);
    setModelLoaded(false);
    await load3d({
      base: `/output/${result.id}`,
      view: "interior",
      scene: result.scene,
      edits: result.edits || {},
      source: sourceRef.current,
      fit: true,
      floorOverride: nextFloor,
    });
    showNotice(
      "Interior and services rebuilt. Use Show all services clearly or select a construction stage.",
    );
  };

  const enterRoom = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene || busyRef.current) return;
    const level = floorRef.current === "all" ? 0 : Number(floorRef.current);
    const layout =
      level && currentScene.upper_floors
        ? currentScene.upper_floors.find((item) => item.level === level)
        : currentScene;
    if (!layout) return;
    const rooms = (layout.rooms || []) as Record<string, any>[];
    const room = rooms.find((item) => item.id === roomCameraRef.current);
    if (!room) return;
    const nextFloor = String(level);
    setFloorState(nextFloor);
    setViewState("interior");
    setCeilings(true);
    setWorkspaceMode("3d");
    await load3d({
      base: baseRef.current,
      view: "interior",
      scene: currentScene,
      edits: editsRef.current,
      source: sourceRef.current,
      fit: false,
      floorOverride: nextFloor,
      layersOverride: { ceilings: true },
    });
    engineRef.current?.focusRoom(
      room,
      level,
      layout as Record<string, any>,
    );
    showNotice("Eye-level room view. Drag to orbit; scroll to zoom.");
  };

  const saveProject = () => {
    if (!sceneRef.current) {
      showNotice("Load or generate a design first.", true);
      return;
    }
    downloadBlob(
      JSON.stringify(
        {
          version: 1,
          scene: sceneRef.current,
          edits: editsRef.current,
          prompt: lastPromptRef.current,
        },
        null,
        2,
      ),
      "form-project.json",
      "application/json",
    );
    setDirty(false);
    showNotice("Project saved, including your object edits.");
  };

  const openProjectFile = async (file: File) => {
    try {
      if (file.size > 2_000_000) throw new Error("Project file exceeds 2 MB.");
      const packet = JSON.parse(await file.text());
      if (packet.version !== 1 || !packet.scene) {
        throw new Error("Unsupported project file.");
      }
      const result = await jobWithBusy("build", {
        scene: packet.scene,
        edits: packet.edits || {},
      });
      if (!result || !result.scene) return;
      setSource("project");
      setScene(result.scene);
      setEdits(result.edits || {});
      setBase(`/output/${result.id}`);
      setViewState(viewRef.current);
      setHas3d(true);
      setWorkspaceMode("3d");
      setFpBaselineScene(clone(result.scene));
      setFpSceneKey((value) => value + 1);
      if (typeof packet.prompt === "string") setLastPrompt(packet.prompt);
      showStudio();
      setPhase("ready");
      addBubble("system", "Saved project restore ho gaya.");
      setModelLoaded(false);
      await load3d({
        base: `/output/${result.id}`,
        view: viewRef.current,
        scene: result.scene,
        edits: result.edits || {},
        source: "project",
        fit: true,
        resetEdits: true,
      });
      showNotice("Project restored.");
    } catch (error) {
      showNotice(error instanceof Error ? error.message : String(error), true);
    }
  };

  const exportProject = async (extension: "glb" | "blend") => {
    if (!sceneRef.current) {
      showNotice("Load or generate a design first.", true);
      return;
    }
    const result = await jobWithBusy("build", {
      scene: sceneRef.current,
      edits: editsRef.current,
    });
    if (!result) return;
    const fileName =
      extension === "glb"
        ? `residence-${viewRef.current}.glb`
        : "residence.blend";
    downloadUrl(
      `/output/${result.id}/${
        extension === "glb" ? `${viewRef.current}.glb` : "design.blend"
      }`,
      fileName,
    );
    showNotice("Export includes current object edits.");
  };

  const screenshot = () => {
    const dataUrl = engineRef.current?.screenshot();
    if (!dataUrl) return;
    downloadUrl(dataUrl, "form-viewport.png");
  };

  const openBoq = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene) {
      showNotice("Load or generate a design first.", true);
      return;
    }
    setBoqOpen(true);
    setBoqLoading(true);
    setBoqError(null);
    setBoqReport(null);
    try {
      const report = await fetchBoq(
        currentScene,
        configRef.current?.token || "",
      );
      setBoqReport(report as unknown as BoqReport);
    } catch (error) {
      setBoqError(error instanceof Error ? error.message : String(error));
    } finally {
      setBoqLoading(false);
    }
  };

  const downloadBoqCsv = async () => {
    const currentScene = sceneRef.current;
    if (!currentScene) return;
    setBoqDownloading(true);
    try {
      const blob = await fetchBoqCsv(
        currentScene,
        configRef.current?.token || "",
      );
      downloadBlob(blob, "boq-bom.csv", "text/csv;charset=utf-8");
    } catch (error) {
      showNotice(error instanceof Error ? error.message : String(error), true);
    } finally {
      setBoqDownloading(false);
    }
  };

  const renderImageAction = async () => {
    if (
      construction !== "finished" ||
      electrical ||
      cold ||
      hot ||
      drain
    ) {
      showNotice(
        "Use Viewport screenshot for concept service/construction views. Switch off service layers and select Finished architecture for a Cycles render.",
        true,
      );
      return;
    }
    if (!sceneRef.current) {
      showNotice("Load or generate a design first.", true);
      return;
    }
    showNotice(
      "Rendering a 1200 × 900 image in Blender Cycles. This can take a few minutes.",
      false,
      true,
    );
    const cameraState = engineRef.current?.getCameraState() || {
      camera: [0, 0, 0],
      target: [0, 0, 0],
      sun: [0, 0, 0],
      exposure,
    };
    const result = await jobWithBusy("render", {
      scene: sceneRef.current,
      edits: editsRef.current,
      view: viewRef.current,
      presentation: {
        floor: floorRef.current,
        ceilings,
        camera: cameraState.camera,
        target: cameraState.target,
        sun: cameraState.sun,
        exposure,
      },
    });
    if (result?.render) {
      setNotice(null);
      setRenderImage(result.render);
      setRenderOpen(true);
    }
  };

  const editBrief = () => {
    setPendingBrief(null);
    setPhase("editing");
    setDraft(pendingPromptRef.current);
    setChatPlaceholder("Message likhein…");
    requestAnimationFrame(() => chatTextareaRef.current?.focus());
  };

  const customSuggestion = () => {
    setChatPlaceholder(
      "Apni preferred footprint ya room size changes likhein…",
    );
    requestAnimationFrame(() => chatTextareaRef.current?.focus());
  };

  const servicesActive = electrical || cold || hot || drain;
  const layerLabel =
    construction !== "finished"
      ? construction.toUpperCase()
      : servicesActive
        ? isolate
          ? "SERVICES ISOLATED"
          : "BUILDING + SERVICES"
        : "FINISHED";
  const viewModeLabel = `${layerLabel} / ${shading.toUpperCase()}`;
  const sceneBadge = `${
    source === "example"
      ? "EXAMPLE"
      : source === "groq"
        ? "GROQ"
        : source === "floorplan"
          ? "FLOORPLAN"
          : "PROJECT"
  } / ${scene?.storeys || 1} FLOORS`;

  const level = floor === "all" ? 0 : Number(floor);
  const activeLayout =
    level && scene
      ? scene.upper_floors?.find((item) => item.level === level)
      : scene;
  const roomOptions = (
    (activeLayout?.rooms || []) as Record<string, any>[]
  )
    .filter((room) => room.kind !== "stairs")
    .map((room) => ({ id: String(room.id), name: String(room.name) }));

  return (
    <div className="studio-app flex min-h-dvh flex-col text-ink">
      <Header
        inStudio={studioVisible}
        dirty={dirty}
        busy={busy}
        onSave={saveProject}
        onOpen={() => fileInputRef.current?.click()}
        onRender={() => {
          void renderImageAction();
        }}
        projects={{
          getProject: () =>
            sceneRef.current
              ? {
                  scene: sceneRef.current,
                  edits: editsRef.current,
                  prompt: lastPromptRef.current,
                }
              : null,
          onProjectSaved: () => setDirty(false),
          onOpenProject: (project) => {
            if (
              dirtyRef.current &&
              !window.confirm("Unsaved changes khatam ho jayengi. Open karein?")
            ) {
              return;
            }
            // Same path as opening a saved project file.
            void openProjectFile(
              new File(
                [JSON.stringify({ version: 1, ...project })],
                "project.json",
              ),
            );
          },
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void openProjectFile(file);
        }}
      />

      {!studioVisible && (
        <Landing
          config={config}
          configError={configError}
          upload={upload}
          uploadNote={uploadNote}
          busy={busy}
          onAttach={(file) => {
            void selectFloorplanImage(file);
          }}
          onRemoveUpload={clearFloorplanUpload}
          onSubmit={handleLandingSubmit}
          onLoadExample={() => {
            if (requireLogin()) void demo();
          }}
        />
      )}

      <main
        className={`studio-editor-grid grid h-[calc(100dvh-62px)] ${
          rightOpen ? "inspector-open" : "inspector-collapsed"
        } max-[800px]:h-[calc(100dvh-56px)] max-[520px]:h-auto max-[520px]:flex max-[520px]:flex-col ${
          studioVisible ? "" : "hidden"
        }`}
      >
        <ChatPanel
          messages={messages}
          busy={busy}
          upload={upload}
          uploadNote={uploadNote}
          draft={draft}
          setDraft={setDraft}
          placeholder={chatPlaceholder}
          textareaRef={chatTextareaRef}
          onAttach={(file) => {
            void selectFloorplanImage(file);
          }}
          onRemoveUpload={clearFloorplanUpload}
          onSubmit={handleChatSubmit}
          onConfirm={(brief, previous) => {
            void confirmBuild(brief, previous);
          }}
          onFloorMap={(brief, previous) => {
            void prepareFloorMap(brief, previous);
          }}
          onEditBrief={editBrief}
          onOptionA={() => {
            void requestLocalLayoutSuggestion();
          }}
          onPrompt={(prompt) => {
            void submitPrompt(prompt);
          }}
          onCustomSuggestion={customSuggestion}
          onClarify={(messageId, answers, summary) => {
            void submitClarification(messageId, answers, summary);
          }}
        />

        <Workspace
          viewportRef={viewportRef}
          workspaceMode={workspaceMode}
          setWorkspaceMode={setWorkspaceMode}
          scene={scene}
          has3d={has3d}
          modelLoaded={modelLoaded}
          view={view}
          setView={(nextView) => {
            void changeView(nextView);
          }}
          floor={floor}
          setFloor={changeFloor}
          viewModeLabel={viewModeLabel}
          onNormalView={() => {
            void normalView();
          }}
          onFrame={() => engineRef.current?.frameScene()}
          shading={shading}
          setShading={setShading}
          sceneBadge={sceneBadge}
          tool={tool}
          setTool={(nextTool) => {
            setTool(nextTool);
            engineRef.current?.setTool(nextTool);
          }}
          onUndo={() => engineRef.current?.undo()}
          onRedo={() => engineRef.current?.redo()}
          onCamera={(preset) => engineRef.current?.setCamera(preset)}
          selectedInfo={selectedInfo}
          status={status}
          stats={stats}
          notice={notice}
          busy={busy}
          floorplan={{
            sceneKey: fpSceneKey,
            canReset: Boolean(fpBaselineScene),
            statusText: fpStatus.text,
            statusValid: fpStatus.valid,
            onSceneChange: (nextScene) => setScene(nextScene),
            onDirty: () => setDirty(true),
            onValidate: (nextScene) => validateFloorPlan(nextScene),
            onBuild: () => {
              void buildFromCurrentScene();
            },
            onRepair: () => {
              void repairFloorPlanWithAI();
            },
            onAutoFurnish: () => {
              void autoFurnishFloorPlan();
            },
            onReset: resetFloorPlan,
          }}
        />

        <RightPanel
          objects={objects}
          search={search}
          setSearch={setSearch}
          selectedInfo={selectedInfo}
          onSelectEntity={(entity) =>
            engineRef.current?.selectEntity(entity)
          }
          onResetObject={() => engineRef.current?.resetSelected()}
          onColor={(color) => engineRef.current?.setColor(color)}
          onTransform={(field, index, value) =>
            engineRef.current?.setTransformField(field, index, value)
          }
          snap={snap}
          setSnap={setSnap}
          grid={grid}
          setGrid={setGrid}
          edges={edges}
          setEdges={setEdges}
          shadows={shadows}
          setShadows={setShadows}
          exposure={exposure}
          setExposure={setExposure}
          sun={sun}
          setSun={setSun}
          roomOptions={roomOptions}
          roomCamera={roomCamera}
          setRoomCamera={setRoomCamera}
          ceilings={ceilings}
          setCeilings={setCeilings}
          onRebuildInterior={() => {
            void rebuildInterior();
          }}
          onEnterRoom={() => {
            void enterRoom();
          }}
          construction={construction}
          setConstruction={setConstruction}
          electrical={electrical}
          setElectrical={setElectrical}
          isolate={isolate}
          setIsolate={setIsolate}
          cold={cold}
          setCold={setCold}
          hot={hot}
          setHot={setHot}
          drain={drain}
          setDrain={setDrain}
          onShowServices={showServices}
          base={base}
          onExportGlb={() => {
            void exportProject("glb");
          }}
          onExportBlend={() => {
            void exportProject("blend");
          }}
          onScreenshot={screenshot}
          onOpenBoq={() => {
            void openBoq();
          }}
          busy={busy}
          open={rightOpen}
          onToggle={() => setRightOpen((value) => !value)}
        />
      </main>

      {renderOpen && renderImage && (
        <RenderDialog
          imageUrl={renderImage}
          onClose={() => setRenderOpen(false)}
        />
      )}

      {boqOpen && (
        <BoqDialog
          report={boqReport}
          loading={boqLoading}
          error={boqError}
          downloading={boqDownloading}
          onClose={() => setBoqOpen(false)}
          onDownloadCsv={() => {
            void downloadBoqCsv();
          }}
        />
      )}
    </div>
  );
}
