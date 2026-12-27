import React, { useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  Platform,
  ActivityIndicator,
  NativeModules,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Constants from "expo-constants";
import type { Project } from "../lib/api";
import { fit } from "../lib/model";
let cached: any;
function nativeViro() {
  if (Platform.OS === "web" || Constants.executionEnvironment === "storeClient")
    return null;
  // Do not import Viro JS on an Expo Go/old dev client that has no native Viro modules.
  if (
    !NativeModules.VRTMaterialManager ||
    !NativeModules.VRTARSceneNavigatorModule
  )
    return null;
  if (!cached) cached = require("@reactvision/react-viro");
  return cached;
}

function fullScaleWidth(project: Project) {
  const sceneWidth = Number(project.scene?.width);
  const sceneDepth = Number(project.scene?.depth);
  if (sceneWidth > 0 && sceneDepth > 0)
    return Math.min(50, Math.max(1, sceneWidth, sceneDepth));
  const bounds = project.views.exterior?.bounds;
  if (
    !bounds ||
    !Array.isArray(bounds.min) ||
    !Array.isArray(bounds.max) ||
    bounds.min.length < 3 ||
    bounds.max.length < 3
  )
    return 10;
  const spans = [
    Number(bounds.max[0]) - Number(bounds.min[0]),
    Number(bounds.max[2]) - Number(bounds.min[2]),
  ].filter(Number.isFinite);
  return Math.min(50, Math.max(1, ...spans));
}

function roomList(project: Project) {
  const scene = project.scene;
  if (!scene || !project.views.interior) return [];
  const ground = (Array.isArray(scene.rooms) ? scene.rooms : []).map(
    (room: any) => ({
      ...room,
      level: 0,
      elevation: 0,
    }),
  );
  const upper = (
    Array.isArray(scene.upper_floors) ? scene.upper_floors : []
  ).flatMap((floor: any) =>
    (Array.isArray(floor.rooms) ? floor.rooms : []).map((room: any) => ({
      ...room,
      level: floor.level,
      elevation: Number(floor.elevation ?? floor.level * scene.storey_height),
    })),
  );
  return [...ground, ...upper].filter(
    (room: any) =>
      Number.isFinite(room.x) &&
      Number.isFinite(room.y) &&
      Number(room.width) > 0 &&
      Number(room.depth) > 0,
  );
}

function Building({ data }: { data: any }) {
  const V = nativeViro();
  const model = data.project.views[data.view];
  const normalized = fit(
    model.bounds,
    data.ar ? data.width : data.roomId ? data.realWidth : 2.5,
  );
  return (
    <V.ViroNode
      position={data.offset}
      rotation={[0, data.yaw, 0]}
      scale={[normalized.scale, normalized.scale, normalized.scale]}
      dragType={data.ar ? "FixedToWorld" : "FixedDistance"}
      onDrag={(position: number[]) => data.onDrag(position)}
      onPinch={(state: number, factor: number) => data.onPinch(state, factor)}
      onRotate={(state: number, degrees: number) =>
        data.onRotate(state, degrees)
      }
    >
      <V.Viro3DObject
        source={model.asset ?? { uri: model.uri }}
        type="GLB"
        position={normalized.position}
        onLoadStart={() => data.setStatus("Loading building…")}
        onLoadEnd={() =>
          data.setStatus(
            data.ar
              ? "Drag the model to position it. Pinch to resize; twist to rotate."
              : "Drag to orbit · controls below",
          )
        }
        onError={(event: any) =>
          data.setStatus(
            "Model could not load. Check the backend connection. " +
              String(event?.nativeEvent?.error ?? ""),
          )
        }
      />
    </V.ViroNode>
  );
}
function PreviewScene(props: any) {
  const V = nativeViro();
  const data = props.sceneNavigator.viroAppProps;
  const room = data.rooms.find(
    (item: any) => String(item.id) === String(data.roomId),
  );
  const roomCamera = room
    ? (() => {
        const model = data.project.views.interior;
        const fitted = fit(model.bounds, data.realWidth);
        const scale = fitted.scale;
        const cx =
          (Number(room.x) + Number(room.width) / 2 + fitted.position[0]) *
          scale;
        const cy = (Number(room.elevation) + 1.55 + fitted.position[1]) * scale;
        const cz =
          (-Number(room.y) - Number(room.depth) / 2 + fitted.position[2]) *
          scale;
        const inset = Math.max(
          0.55,
          Math.min(1.15, Number(room.depth) * scale * 0.32),
        );
        return {
          position: [cx, cy, cz + inset],
          focalPoint: [cx, cy, cz - inset],
        };
      })()
    : data.roomId
      ? (() => {
          const model = data.project.views.interior;
          const fitted = fit(model.bounds, data.realWidth);
          const cy = (1.55 + fitted.position[1]) * fitted.scale;
          return {
            position: [0, cy, fitted.position[2] * fitted.scale + 1.6],
            focalPoint: [0, cy, 0],
          };
        })()
      : null;
  return (
    <V.ViroScene>
      <V.ViroSkyBox color="#dfe7df" />
      <V.ViroAmbientLight color="#ffffff" intensity={500} />
      <V.ViroDirectionalLight
        color="#fff4df"
        direction={[-1, -2, -1]}
        intensity={1000}
      />
      <V.ViroOrbitCamera
        position={roomCamera?.position ?? [0, data.height, data.distance]}
        focalPoint={roomCamera?.focalPoint ?? [0, 0.5, 0]}
        active
        canPinch
        canRotate
      />
      <Building data={data} />
    </V.ViroScene>
  );
}
function ARScene(props: any) {
  const V = nativeViro();
  const selector = useRef<any>(null);
  const lastLightUpdate = useRef(0);
  const data = props.sceneNavigator.viroAppProps;
  return (
    <V.ViroARScene
      anchorDetectionTypes={["PlanesHorizontal"]}
      onTrackingUpdated={(state: number) => {
        if (state === 3)
          data.setStatus(
            "Move your phone slowly. Tap a detected horizontal surface.",
          );
      }}
      onAnchorFound={(a: any) => selector.current?.handleAnchorFound(a)}
      onAnchorUpdated={(a: any) => selector.current?.handleAnchorUpdated(a)}
      onAnchorRemoved={(a: any) =>
        a && selector.current?.handleAnchorRemoved(a)
      }
      onAmbientLightUpdate={(update: { intensity: number; color: string }) => {
        const now = Date.now();
        if (
          now - lastLightUpdate.current < 900 ||
          !Number.isFinite(update.intensity)
        )
          return;
        lastLightUpdate.current = now;
        data.setAmbient({
          intensity: Math.max(140, Math.min(850, update.intensity * 0.55)),
          color: update.color || "#ffffff",
        });
      }}
    >
      <V.ViroAmbientLight
        color={data.ambient.color}
        intensity={data.ambient.intensity}
      />
      <V.ViroDirectionalLight
        color="#ffffff"
        direction={[-1, -2, -1]}
        intensity={Math.min(1000, Math.max(250, data.ambient.intensity * 1.15))}
        castsShadow
        shadowMapSize={512}
      />
      <V.ViroARPlaneSelector
        ref={selector}
        alignment="Horizontal"
        hideOverlayOnSelection
        onPlaneSelected={() =>
          data.setStatus(
            "Surface selected. Drag the model to position it; pinch to resize and twist to rotate.",
          )
        }
      >
        <Building data={data} />
      </V.ViroARPlaneSelector>
    </V.ViroARScene>
  );
}
class RenderBoundary extends React.Component<
  { children: React.ReactNode; onError: (message: string) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error.message);
  }
  render() {
    return this.state.failed ? (
      <View style={s.center}>
        <Text style={s.text}>
          Native viewer unavailable. Rebuild the development client with Viro
          installed.
        </Text>
      </View>
    ) : (
      this.props.children
    );
  }
}
export default function Viewer({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const realWidth = fullScaleWidth(project);
  const rooms = roomList(project);
  const tabletopWidth = Math.max(0.25, Math.min(0.8, realWidth / 50));
  const [ar, setAR] = useState(false),
    [view, setView] = useState("exterior"),
    [yaw, setYaw] = useState(0),
    [width, setWidth] = useState(realWidth),
    [roomId, setRoomId] = useState<string | null>(null),
    [offset, setOffset] = useState([0, 0, 0]),
    [ambient, setAmbient] = useState({ intensity: 440, color: "#ffffff" }),
    [distance, setDistance] = useState(3.8),
    [height, setHeight] = useState(2.3),
    [reset, setReset] = useState(0),
    [checking, setChecking] = useState(false),
    [status, setStatus] = useState("Loading 3D preview…");
  const [mode, setMode] = useState<"3d" | "plan">("3d");
  const [floorLevel, setFloorLevel] = useState(0);
  const gestureBase = useRef({ width, distance });
  const rotateBase = useRef(0);
  const levels = [
    ...new Set(rooms.map((room: any) => Number(room.level) || 0)),
  ].sort((a, b) => a - b);
  const planRooms = rooms.filter(
    (room: any) => (Number(room.level) || 0) === floorLevel,
  );
  let V: any;
  try {
    V = nativeViro();
  } catch {
    V = null;
  }
  async function enterAR() {
    setChecking(true);
    try {
      if (!V)
        throw new Error(
          "Native AR needs an installed development build; Expo Go cannot run it.",
        );
      const support = await V.isARSupportedOnDevice();
      if (!support?.isARSupported)
        throw new Error(
          "ARCore does not support this phone. Camera placement needs an ARCore-certified Android device.",
        );
      const permissions = await V.requestRequiredPermissions(["camera"]);
      if (!permissions.camera)
        throw new Error(
          "Camera access is needed for AR. Enable it in Android settings.",
        );
      setAR(true);
      setWidth(realWidth);
      setOffset([0, 0, 0]);
      setRoomId(null);
      setReset((n) => n + 1);
      setStatus(
        "Move slowly to detect a table or floor, then tap its surface.",
      );
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message
          : String(error ?? "Unknown error");
      const reason = detail.includes("ARCORE_NOT_SUPPORTED")
        ? "ARCore does not support this phone. Camera placement needs an ARCore-certified Android device."
        : detail;
      setStatus("AR unavailable: " + reason + " You can continue in 3D.");
    } finally {
      setChecking(false);
    }
  }
  const data = {
    project,
    view,
    yaw,
    width,
    distance,
    height,
    setStatus,
    ar,
    realWidth,
    roomId,
    rooms,
    offset,
    ambient,
    setAmbient,
    onDrag: (position: number[]) => {
      if (
        Array.isArray(position) &&
        position.length === 3 &&
        position.every(Number.isFinite)
      )
        setOffset(position);
    },
    onPinch: (state: number, factor: number) => {
      if (state === 1) {
        gestureBase.current = { width, distance };
        return;
      }
      if (state !== 2 || !Number.isFinite(factor)) return;
      const zoom = Math.max(0.25, Math.min(4, factor));
      if (ar)
        setWidth(
          Math.max(
            0.2,
            Math.min(realWidth * 2, gestureBase.current.width * zoom),
          ),
        );
      else
        setDistance(
          Math.max(1, Math.min(10, gestureBase.current.distance / zoom)),
        );
    },
    onRotate: (state: number, degrees: number) => {
      if (!Number.isFinite(degrees)) return;
      if (state === 1) {
        rotateBase.current = yaw;
        return;
      }
      if (state === 2) setYaw(rotateBase.current - degrees);
    },
  };
  const button = (label: string, action: () => void, selected = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      onPress={action}
      style={[s.button, selected && s.selected]}
    >
      <Text style={[s.text, selected && s.selectedText]}>{label}</Text>
    </Pressable>
  );
  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        {button("‹ Close", onClose)}
        <Text numberOfLines={1} style={s.name}>
          {project.name}
        </Text>
      </View>
      <View style={s.viewport}>
        {mode === "plan" && planRooms.length ? (
          <View style={s.planWrap}>
            <Text style={s.planTitle}>Floor plan</Text>
            <Text style={s.planHint}>Tap a room to enter its 3D view</Text>
            <View style={s.floorPlan}>
              {(() => {
                const left = Math.min(
                  ...planRooms.map((room: any) => Number(room.x)),
                );
                const top = Math.min(
                  ...planRooms.map((room: any) => Number(room.y)),
                );
                const right = Math.max(
                  ...planRooms.map(
                    (room: any) => Number(room.x) + Number(room.width),
                  ),
                );
                const bottom = Math.max(
                  ...planRooms.map(
                    (room: any) => Number(room.y) + Number(room.depth),
                  ),
                );
                const scale = Math.min(
                  270 / Math.max(1, right - left),
                  300 / Math.max(1, bottom - top),
                );
                return planRooms.map((room: any) => {
                  const label = room.name || room.kind || "Room";
                  return (
                    <Pressable
                      key={String(room.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Enter ${label}`}
                      onPress={() => {
                        setRoomId(String(room.id));
                        setView("interior");
                        setMode("3d");
                        setStatus(
                          `Inside ${label}. Pinch to zoom; twist to rotate.`,
                        );
                      }}
                      style={[
                        s.planRoom,
                        {
                          left: 12 + (Number(room.x) - left) * scale,
                          top: 12 + (Number(room.y) - top) * scale,
                          width: Math.max(48, Number(room.width) * scale),
                          height: Math.max(38, Number(room.depth) * scale),
                        },
                        roomId === String(room.id) && s.planRoomSelected,
                      ]}
                    >
                      <Text numberOfLines={2} style={s.planRoomName}>
                        {label}
                      </Text>
                      <Text style={s.planRoomArea}>
                        {(Number(room.width) * Number(room.depth)).toFixed(1)}{" "}
                        m²
                      </Text>
                    </Pressable>
                  );
                });
              })()}
            </View>
          </View>
        ) : mode === "plan" ? (
          <View style={s.center}>
            <Text style={s.name}>No floor map in this project</Text>
            <Text style={s.text}>Open the 3D view to explore this model.</Text>
          </View>
        ) : V ? (
          <RenderBoundary key={`${ar}-${reset}`} onError={setStatus}>
            {ar ? (
              <V.ViroARSceneNavigator
                style={{ flex: 1 }}
                initialScene={{ scene: ARScene }}
                viroAppProps={data}
                pbrEnabled
              />
            ) : (
              <V.Viro3DSceneNavigator
                style={{ flex: 1 }}
                initialScene={{ scene: PreviewScene }}
                viroAppProps={data}
                hdrEnabled
                pbrEnabled
              />
            )}
          </RenderBoundary>
        ) : (
          <View style={s.center}>
            <Text style={s.name}>Install the native development build</Text>
            <Text style={s.text}>
              This screen uses native 3D and AR. It is unavailable in Expo Go
              and web previews.
            </Text>
          </View>
        )}
        <View pointerEvents="none" style={s.badge}>
          <Text style={s.text}>{ar ? "AR · TABLETOP" : "3D EXPLORER"}</Text>
        </View>
      </View>
      <View style={s.controls}>
        <View style={s.modeBar}>
          {button("3D Explorer", () => setMode("3d"), mode === "3d")}
          {!!rooms.length &&
            button("2D Floor Map", () => setMode("plan"), mode === "plan")}
          {mode === "plan" && levels.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.floorTabs}
            >
              {levels.map((level) =>
                button(
                  `Floor ${level + 1}`,
                  () => setFloorLevel(level),
                  floorLevel === level,
                ),
              )}
            </ScrollView>
          )}
        </View>
        {mode === "3d" && (
          <>
            <View style={s.row}>
              {Object.keys(project.views).map((v) =>
                button(
                  v === "interior"
                    ? "Roof off"
                    : v[0].toUpperCase() + v.slice(1),
                  () => {
                    setView(v);
                    if (v !== "interior") setRoomId(null);
                  },
                  view === v && !roomId,
                ),
              )}
            </View>
            {!ar && !!project.views.interior && (
              <View style={s.roomSection}>
                <View style={s.roomHeading}>
                  <Text style={s.roomTitle}>Enter a room</Text>
                  {!!roomId && button("Whole home", () => setRoomId(null))}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={s.roomList}
                >
                  {rooms.length
                    ? rooms.map((room: any) => {
                        const label = `${room.name || room.kind || "Room"}${room.level ? ` · floor ${room.level + 1}` : ""}`;
                        return button(
                          label,
                          () => {
                            setRoomId(String(room.id));
                            setView("interior");
                            setStatus(
                              `Inside ${room.name || room.kind || "room"} · drag to look around.`,
                            );
                          },
                          roomId === String(room.id),
                        );
                      })
                    : button(
                        "Enter interior",
                        () => {
                          setRoomId("__interior__");
                          setView("interior");
                          setStatus("Interior view · drag to look around.");
                        },
                        roomId === "__interior__",
                      )}
                </ScrollView>
              </View>
            )}
            <Text accessibilityLiveRegion="polite" style={s.status}>
              {roomId
                ? `Room view · ${rooms.find((room: any) => String(room.id) === roomId)?.name || "Selected room"}. Drag to look around.`
                : status}
            </Text>
            <View style={s.row}>
              {button("↶ Rotate", () => setYaw((v) => v - 15))}
              {button("Rotate ↷", () => setYaw((v) => v + 15))}
              {button(ar ? "Smaller" : "Zoom −", () =>
                ar
                  ? setWidth((v) => Math.max(0.2, v * 0.85))
                  : setDistance((v) => Math.min(8, v + 0.4)),
              )}
              {button(ar ? "Larger" : "Zoom +", () =>
                ar
                  ? setWidth((v) => Math.min(realWidth * 2, v * 1.15))
                  : setDistance((v) => Math.max(1.5, v - 0.4)),
              )}
            </View>
            {!ar && (
              <View style={s.row}>
                {button("Eye level", () => setHeight(0.8))}
                {button("Bird’s eye", () => setHeight(3.5))}
              </View>
            )}
            {ar ? (
              <>
                <View style={s.row}>
                  {button(
                    "Tabletop",
                    () => setWidth(tabletopWidth),
                    width < realWidth * 0.2,
                  )}
                  {button(
                    "Life-size",
                    () => setWidth(realWidth),
                    width >= realWidth * 0.2,
                  )}
                  <Text style={s.text}>{width.toFixed(2)} m wide</Text>
                </View>
                <Text style={s.scaleHint}>
                  {width < realWidth * 0.2
                    ? "Tabletop scale · drag to position, pinch to resize, twist to rotate."
                    : "Life-size · scan an open floor area, then drag/pinch/twist to adjust."}
                </Text>
                <View style={s.row}>
                  {button("Reposition", () => {
                    setReset((n) => n + 1);
                    setOffset([0, 0, 0]);
                    setStatus("Scan and tap a new surface.");
                  })}
                  {button("Back to 3D", () => {
                    setAR(false);
                    setStatus("Loading 3D preview…");
                  })}
                </View>
              </>
            ) : (
              button(
                checking ? "Checking device…" : "Open camera AR →",
                () => {
                  if (!checking) enterAR();
                },
                true,
              )
            )}
            {checking && <ActivityIndicator color="#d2b17a" />}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f3eee6" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    backgroundColor: "#fbf8f2",
    borderBottomWidth: 1,
    borderBottomColor: "#d8cfc1",
  },
  name: { fontSize: 17, fontWeight: "700", color: "#253f38", flexShrink: 1 },
  viewport: {
    flex: 1,
    backgroundColor: "#dce3dc",
    marginHorizontal: 10,
    marginTop: 10,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#c9d1c6",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 28,
    gap: 16,
    backgroundColor: "#e7ece5",
  },
  controls: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 6,
    backgroundColor: "#fbf8f2",
    borderTopWidth: 1,
    borderTopColor: "#d8cfc1",
  },
  modeBar: { flexDirection: "row", gap: 7, alignItems: "center" },
  floorTabs: { gap: 6, paddingHorizontal: 3 },
  roomSection: { gap: 5 },
  roomHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  roomTitle: { color: "#253f38", fontSize: 13, fontWeight: "700" },
  roomList: { gap: 7, paddingRight: 3 },
  scaleHint: { color: "#68736c", fontSize: 11 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 7, alignItems: "center" },
  button: {
    paddingHorizontal: 13,
    paddingVertical: 10,
    backgroundColor: "#eee8de",
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "#d8cfc1",
  },
  selected: { backgroundColor: "#426b47", borderColor: "#426b47" },
  selectedText: { color: "#ffffff", fontWeight: "700" },
  text: { color: "#42534a", fontSize: 12, lineHeight: 20 },
  status: { fontSize: 12, color: "#657168", lineHeight: 19, minHeight: 38 },
  badge: {
    position: "absolute",
    top: 16,
    left: 16,
    backgroundColor: "#fbf8f2ee",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#c9d1c6",
  },
  planWrap: { flex: 1, backgroundColor: "#eef0e9", padding: 14 },
  planTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: "#253f38",
    marginBottom: 3,
  },
  planHint: { fontSize: 12, color: "#68736c", marginBottom: 12 },
  floorPlan: {
    width: 300,
    height: 340,
    alignSelf: "center",
    borderWidth: 2,
    borderColor: "#426b47",
    backgroundColor: "#fbf8f2",
    borderRadius: 8,
  },
  planRoom: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
    borderWidth: 1.5,
    borderColor: "#8a9c86",
    backgroundColor: "#e2e8dc",
    borderRadius: 5,
  },
  planRoomSelected: {
    backgroundColor: "#d4e3ce",
    borderColor: "#426b47",
    borderWidth: 2,
  },
  planRoomName: {
    color: "#253f38",
    fontSize: 10,
    fontWeight: "700",
    textAlign: "center",
  },
  planRoomArea: { color: "#68736c", fontSize: 9, marginTop: 2 },
});
