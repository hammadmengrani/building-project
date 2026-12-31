import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  ActivityIndicator,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BACKEND_URL } from "./lib/config";
import { completedProject, Job, Project, request } from "./lib/api";
import { Account, forgetAccount, restoreAccount, signOut } from "./lib/auth";
import AuthScreen from "./AuthScreen";
import Viewer from "./ar/Viewer";
import sampleManifest from "../assets/sample-manifest.json";

const PROMPT =
  "Create a spacious single-storey Pakistani family home, 18 x 16 metres. Exactly two large bedrooms, one shared bathroom, one generous open living/dining lounge and one kitchen with connected circulation. Prioritize a wide lounge with sofas facing a media wall and a coffee table; avoid extra small rooms. Use warm ivory plaster, walnut furniture, muted olive upholstery and pale stone floors. Provide usable doors and exterior windows. Keep furniture clear of all doors. No extra floors, pool or vehicles.";
const SAMPLE: Project = {
  id: "sample",
  name: "The quiet residence",
  created: 0,
  views: Object.fromEntries(
    ["exterior", "interior", "cutaway"].map((view) => [
      view,
      {
        asset:
          view === "exterior"
            ? require("../assets/sample-exterior.glb")
            : view === "interior"
              ? require("../assets/sample-interior.glb")
              : require("../assets/sample-cutaway.glb"),
        bounds: (sampleManifest.views as any)[view].bounds,
      },
    ]),
  ),
};
const KEY = "form.mobile.v1";
type Pending = { origin: string; id: string; owner?: string };
function isSavedProject(value: any): value is Project {
  const bounds = value?.views?.exterior?.bounds;
  return Boolean(
    value &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    value.views &&
    Array.isArray(bounds?.min) &&
    Array.isArray(bounds?.max) &&
    bounds.min.length === 3 &&
    bounds.max.length === 3,
  );
}
function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        secondary && s.secondary,
        disabled && { opacity: 0.45 },
      ]}
    >
      <Text style={[s.buttonText, secondary && { color: "#254c48" }]}>
        {title}
      </Text>
    </Pressable>
  );
}
export default function App() {
  const [tab, setTab] = useState("Home");
  const [projects, setProjects] = useState<Project[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [ready, setReady] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<Project | null>(null);
  const active = useRef(false);
  const pollRunning = useRef(false);
  const submitRunning = useRef(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  useEffect(() => {
    restoreAccount()
      .then(setAccount)
      .catch(() => {});
  }, []);
  // Projects saved on this phone before accounts existed have no owner.
  const mine = projects.filter(
    (p) => !p.owner || p.owner === account?.email,
  );
  /** Runs the action when logged in, otherwise shows the login screen. */
  function guard(action: () => void) {
    if (account) action();
    else setShowAuth(true);
  }
  async function logOut() {
    try {
      await signOut();
      setMessage("Logged out.");
    } catch {
      setMessage("Logged out on this phone.");
    }
    setPending(null);
    setAccount(null);
  }
  useEffect(() => {
    active.current = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const data = JSON.parse(raw);
          setProjects(
            Array.isArray(data.projects)
              ? data.projects.filter(isSavedProject)
              : [],
          );
          setPending(
            data.pending &&
              typeof data.pending.origin === "string" &&
              typeof data.pending.id === "string"
              ? data.pending
              : null,
          );
        }
      })
      .catch(() => setMessage("Saved workspace could not be read."))
      .finally(() => setReady(true));
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (ready)
      AsyncStorage.setItem(KEY, JSON.stringify({ projects, pending })).catch(
        () => setMessage("Phone storage is full; workspace was not saved."),
      );
  }, [ready, projects, pending]);
  useEffect(() => {
    if (!pending || !ready) return;
    let stopped = false;
    const poll = async () => {
      if (pollRunning.current) return;
      pollRunning.current = true;
      try {
        const job: Job = await request(
          pending.origin,
          "/api/jobs/" + encodeURIComponent(pending.id),
        );
        if (stopped) return;
        setMessage(job.message || job.status);
        if (job.status === "complete") {
          try {
            const project = await completedProject(pending.origin, job);
            if (stopped) return;
            setProjects((old) => [
              { ...project, owner: pending.owner },
              ...old.filter((p) => p.id !== project.id),
            ]);
            setPending(null);
            setTab("Projects");
            setMessage(
              "Your building is ready. Open it when you’re ready to explore.",
            );
          } catch (error) {
            if (!stopped) {
              setPending(null);
              setMessage(
                "The design finished, but its mobile 3D files could not be loaded. " +
                  (error as Error).message,
              );
            }
          }
        } else if (["failed", "needs_input"].includes(job.status)) {
          setPending(null);
          setMessage(job.message || "Please revise the design brief.");
        }
      } catch (error) {
        if (!stopped)
          setMessage(
            "Connection interrupted. Reconnecting to this job — no new Groq request. " +
              (error as Error).message,
          );
      } finally {
        pollRunning.current = false;
      }
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pending, ready]);
  async function generate(example = false) {
    if (submitRunning.current || pending) return;
    submitRunning.current = true;
    setBusy(true);
    setMessage("Connecting to your studio…");
    try {
      const url = BACKEND_URL;
      const config = await request(url, "/api/config");
      if (!config.blender)
        throw new Error("Blender is unavailable on the backend.");
      if (!example && !config.groq)
        throw new Error(
          "Configure Groq on the backend or explore the offline sample.",
        );
      const body = example
        ? { scene: await request(url, "/api/demo"), edits: {} }
        : { prompt };
      const job = await request(
        url,
        example ? "/api/build" : "/api/design",
        body,
        config.token,
        90000,
      );
      setPending({ origin: url, id: job.id, owner: account?.email });
      setMessage(
        "Building your scene. You can leave this screen; progress is saved.",
      );
    } catch (error) {
      if ((error as { status?: number }).status === 401) {
        await forgetAccount();
        setAccount(null);
        setShowAuth(true);
      }
      const timedOut = (error as Error).name === "AbortError";
      const detail = timedOut
        ? "The studio took too long to accept this request. Check the Projects tab and backend job list before submitting again."
        : (error as Error).message;
      setMessage(timedOut ? detail : `${detail} No automatic retry was sent.`);
    } finally {
      submitRunning.current = false;
      if (active.current) setBusy(false);
    }
  }
  async function openMarkerAR() {
    try {
      await Linking.openURL("http://localhost:8504/ar/");
    } catch {
      setMessage(
        "Could not open Marker AR. Connect the phone by USB and run: adb reverse tcp:8504 tcp:8504",
      );
    }
  }
  if (showAuth)
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <AuthScreen
          onDone={(user) => {
            setAccount(user);
            setShowAuth(false);
            setMessage(`Logged in as ${user.email}.`);
          }}
          onClose={() => setShowAuth(false)}
        />
      </SafeAreaProvider>
    );
  if (viewer)
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Viewer project={viewer} onClose={() => setViewer(null)} />
      </SafeAreaProvider>
    );
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar style="dark" />
        <View style={s.header}>
          <View style={s.brandRow}>
            <View style={s.brandMark}>
              <Text style={s.brandMarkText}>⌂</Text>
            </View>
            <View>
              <Text style={s.logo}>Apna Ghar</Text>
              <Text style={s.brandSub}>STUDIO · DESIGN IN YOUR HANDS</Text>
            </View>
          </View>
          <View style={s.readyPill}>
            <View style={s.readyDot} />
            <Text style={s.readyText}>READY</Text>
          </View>
        </View>
        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            contentContainerStyle={s.content}
            keyboardShouldPersistTaps="handled"
          >
            {tab === "Home" && (
              <>
                <Text style={s.eyebrow}>YOUR PERSONAL ARCHITECTURE STUDIO</Text>
                <Text style={s.title}>Design a home.{"\n"}Explore it.</Text>
                <Text style={s.body}>
                  Turn your brief into a home, walk through its rooms, and see a
                  3D model through your camera on supported phones.
                </Text>
                <View style={s.hero}>
                  <Image
                    source={require("../assets/interior-preview.png")}
                    style={s.heroImage}
                  />
                  <View style={s.heroCaption}>
                    <Text style={s.cardTitle}>The quiet residence</Text>
                    <Text style={s.muted}>
                      Detailed interior · included sample · no Groq call
                    </Text>
                  </View>
                </View>
                <Button
                  title="Explore in 3D →"
                  onPress={() => guard(() => setViewer(SAMPLE))}
                />
                <Button
                  title="Create your own home"
                  secondary
                  onPress={() => guard(() => setTab("Create"))}
                />
                <Text style={s.sectionTitle}>Made for exploring</Text>
                <View style={s.featureCard}>
                  <View style={s.featureIcon}>
                    <Text style={s.featureIconText}>3D</Text>
                  </View>
                  <View style={s.featureCopy}>
                    <Text style={s.featureTitle}>Walk through the design</Text>
                    <Text style={s.muted}>
                      Exterior, roof-off, cutaway and room views
                    </Text>
                  </View>
                </View>
                <View style={s.featureCard}>
                  <View style={s.featureIcon}>
                    <Text style={s.featureIconText}>⌖</Text>
                  </View>
                  <View style={s.featureCopy}>
                    <Text style={s.featureTitle}>See it in your space</Text>
                    <Text style={s.muted}>
                      Surface AR, or marker tracking in your phone browser
                    </Text>
                  </View>
                </View>
                <Button
                  title="Open marker camera AR →"
                  secondary
                  onPress={() => guard(openMarkerAR)}
                />
              </>
            )}
            {tab === "Create" && (
              <>
                <Text style={s.eyebrow}>01 / DESIGN BRIEF</Text>
                <Text style={s.title}>Your home,{"\n"}your words.</Text>
                <Text style={s.body}>
                  Describe the rooms, dimensions, finishes and mood. Generation
                  runs on your studio backend.
                </Text>
                <TextInput
                  accessibilityLabel="Design brief"
                  multiline
                  maxLength={4000}
                  editable={!busy}
                  value={prompt}
                  onChangeText={setPrompt}
                  placeholder="Example: 30 × 40 ft plot, 3 bedrooms, open kitchen, lounge and a small garden…"
                  placeholderTextColor="#8b8d83"
                  style={s.brief}
                  textAlignVertical="top"
                />
                <View style={s.promptMeta}>
                  <Text style={s.muted}>{prompt.length}/4000</Text>
                  <Pressable disabled={busy} onPress={() => setPrompt(PROMPT)}>
                    <Text style={s.link}>Use a sample brief</Text>
                  </Pressable>
                </View>
                <Button
                  title={
                    pending
                      ? "Generation in progress…"
                      : "Generate my building →"
                  }
                  disabled={busy || !!pending || !prompt.trim()}
                  onPress={() => guard(() => generate())}
                />
                <Button
                  title="Build backend example · no Groq"
                  secondary
                  disabled={busy || !!pending}
                  onPress={() => guard(() => generate(true))}
                />
                <Text style={s.muted}>
                  One request builds your brief. You can leave the screen while
                  it runs; progress is saved on this phone.
                </Text>
                {pending && (
                  <View style={s.note}>
                    <ActivityIndicator color="#2d6259" />
                    <Text style={s.body}>Job {pending.id}</Text>
                    <Text style={s.muted}>
                      Progress resumes when you reopen the app.
                    </Text>
                    <Button
                      secondary
                      title="Stop following this job"
                      onPress={() =>
                        Alert.alert(
                          "Stop following?",
                          "The backend keeps running. This only removes the saved progress link.",
                          [
                            { text: "Keep following" },
                            {
                              text: "Stop following",
                              onPress: () => setPending(null),
                            },
                          ],
                        )
                      }
                    />
                  </View>
                )}
              </>
            )}
            {tab === "Projects" && (
              <>
                <Text style={s.eyebrow}>02 / YOUR COLLECTION</Text>
                <Text style={s.title}>Spaces to explore.</Text>
                <Text style={s.body}>
                  Projects stay on this phone. Generated models load from the
                  same backend; keep that server available.
                </Text>
                {[SAMPLE, ...mine].map((project) => (
                  <View style={s.note} key={project.id}>
                    <Text style={s.cardTitle}>{project.name}</Text>
                    <Text style={s.muted}>
                      {project.id === "sample"
                        ? "Included · works offline"
                        : new Date(project.created).toLocaleDateString()}
                    </Text>
                    <Button
                      title="Open building →"
                      onPress={() => guard(() => setViewer(project))}
                    />
                    {project.id !== "sample" && (
                      <Pressable
                        onPress={() =>
                          Alert.alert(
                            "Remove project?",
                            "Only this phone’s saved link will be removed.",
                            [
                              { text: "Cancel" },
                              {
                                text: "Remove",
                                onPress: () =>
                                  setProjects((old) =>
                                    old.filter((p) => p.id !== project.id),
                                  ),
                              },
                            ],
                          )
                        }
                      >
                        <Text style={s.link}>Remove from phone</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </>
            )}
            {tab === "Settings" && (
              <>
                <Text style={s.eyebrow}>03 / SETTINGS</Text>
                <Text style={s.title}>Your studio.</Text>
                <View style={s.note}>
                  <Text style={s.cardTitle}>Account</Text>
                  <Text style={s.body}>
                    {account
                      ? `${account.email} · ${account.plan} plan`
                      : "Log in to design and view homes."}
                  </Text>
                  <Button
                    title={account ? "Log out" : "Log in / Sign up"}
                    secondary={!!account}
                    onPress={account ? logOut : () => setShowAuth(true)}
                  />
                </View>
                <View style={s.note}>
                  <Text style={s.cardTitle}>Native AR requirements</Text>
                  <Text style={s.body}>
                    Install a native development build, not Expo Go. AR
                    surface placement needs an ARCore-supported phone. The
                    marker camera view works in Chrome without ARCore: connect
                    the phone by USB, run `adb reverse tcp:8504 tcp:8504`, then
                    tap “Open marker camera AR” on Home. Show the Hiro marker
                    on another screen or print it.
                  </Text>
                </View>
              </>
            )}
            {!!message && (
              <View accessibilityLiveRegion="polite" style={s.message}>
                {busy && <ActivityIndicator color="#2d6259" />}
                <Text style={s.body}>{message}</Text>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
        <View style={s.tabs}>
          {["Home", "Create", "Projects", "Settings"].map((name, i) => (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === name }}
              onPress={() => setTab(name)}
              style={[s.tab, tab === name && s.tabSelected]}
            >
              <Text style={[s.tabIcon, tab === name && s.active]}>
                {["⌂", "＋", "▤", "⚙"][i]}
              </Text>
              <Text style={[s.tabText, tab === name && s.active]}>{name}</Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f5f3ee" },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderColor: "#dfded7",
    backgroundColor: "#fbfaf6",
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  readyPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "#e9efe5",
    borderWidth: 1,
    borderColor: "#d3ddcf",
  },
  readyDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#4f8354",
  },
  readyText: {
    fontSize: 9,
    color: "#426b47",
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#426b47",
  },
  brandMarkText: {
    color: "#fffdf7",
    fontSize: 25,
    fontWeight: "700",
    marginTop: -4,
  },
  logo: {
    fontSize: 19,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: "#263027",
  },
  brandSub: { fontSize: 8, letterSpacing: 1, color: "#77786f", marginTop: 2 },
  eyebrow: {
    fontSize: 10,
    letterSpacing: 1.8,
    color: "#68736c",
    marginVertical: 8,
  },
  content: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 35 },
  title: {
    fontSize: 38,
    lineHeight: 44,
    color: "#223a35",
    letterSpacing: -1.5,
    marginVertical: 12,
    fontWeight: "500",
  },
  body: { fontSize: 15, lineHeight: 24, color: "#55645e", marginVertical: 8 },
  hero: {
    marginTop: 18,
    marginBottom: 16,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: "#e4ded2",
    borderWidth: 1,
    borderColor: "#d8cfc1",
  },
  heroImage: { width: "100%", height: 225 },
  heroCaption: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    backgroundColor: "#fbf8f2",
  },
  cardTitle: {
    fontSize: 20,
    color: "#253f38",
    fontWeight: "600",
    marginBottom: 6,
  },
  muted: { fontSize: 12, lineHeight: 19, color: "#778179" },
  button: {
    backgroundColor: "#426b47",
    paddingHorizontal: 17,
    paddingVertical: 14,
    borderRadius: 13,
    marginVertical: 6,
    alignItems: "center",
  },
  secondary: {
    backgroundColor: "#fbfaf6",
    borderWidth: 1,
    borderColor: "#c7cfc4",
  },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 15 },
  note: {
    padding: 20,
    borderRadius: 16,
    backgroundColor: "#eaece4",
    marginTop: 22,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#253f38",
    marginTop: 18,
    marginBottom: 4,
  },
  featureCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fbf8f2",
    borderWidth: 1,
    borderColor: "#ded5c8",
    borderRadius: 16,
    padding: 13,
    marginTop: 9,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#e8eee4",
  },
  featureIconText: { color: "#426b47", fontSize: 13, fontWeight: "800" },
  featureCopy: { flex: 1, gap: 2 },
  featureTitle: { fontSize: 13, color: "#253f38", fontWeight: "700" },
  brief: {
    minHeight: 205,
    padding: 18,
    borderWidth: 1,
    borderColor: "#c5cec3",
    backgroundColor: "#fff",
    borderRadius: 14,
    fontSize: 15,
    lineHeight: 23,
    color: "#243d36",
    marginVertical: 18,
  },
  promptMeta: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: -13,
    marginBottom: 4,
  },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#c5cec3",
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    marginVertical: 10,
  },
  label: { fontSize: 11, letterSpacing: 1.4, color: "#6a766d", marginTop: 24 },
  message: {
    padding: 16,
    backgroundColor: "#e1e8dc",
    borderRadius: 12,
    marginTop: 18,
  },
  tabs: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderColor: "#deded5",
    paddingHorizontal: 8,
    paddingTop: 9,
    paddingBottom: 11,
    backgroundColor: "#fbf8f2",
  },
  tab: {
    flex: 1,
    alignItems: "center",
    gap: 3,
    paddingVertical: 5,
    borderRadius: 13,
  },
  tabSelected: { backgroundColor: "#e8eee4" },
  tabIcon: { fontSize: 21, color: "#87928a" },
  tabText: { fontSize: 11, color: "#87928a" },
  active: { color: "#426b47", fontWeight: "700" },
  link: { color: "#7d4b42", paddingVertical: 12, fontSize: 13 },
});
