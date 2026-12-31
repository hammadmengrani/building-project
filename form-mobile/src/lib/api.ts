import { assetURL, backendURL, fit } from "./model";
export type Bounds = { min: number[]; max: number[] };
export type Model = { uri?: string; asset?: number; bounds: Bounds };
export type Project = {
  id: string;
  name: string;
  created: number;
  origin?: string;
  owner?: string;
  scene?: any;
  views: Record<string, Model>;
};
export type Job = {
  id: string;
  status: string;
  message: string;
  scene?: any;
  model?: string;
};
// The logged-in session, sent only to the configured studio.
let session = { origin: "", token: "" };
export function setSession(origin: string, token: string) {
  session = { origin, token };
}
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function request(
  origin: string,
  path: string,
  body?: object,
  token?: string,
  timeoutMs = 20000,
) {
  const control = new AbortController();
  const timeout = setTimeout(() => control.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(backendURL(origin) + path, {
        signal: control.signal,
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { "X-Studio-Token": token } : {}),
          ...(session.token && origin === session.origin
            ? { Authorization: `Bearer ${session.token}` }
            : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError")
        throw new Error(`Studio request timed out at ${origin}.`);
      throw new Error(
        `Can't reach the studio at ${origin}. Keep the phone and computer on the same Wi-Fi, then start the backend with ./run.sh --host 0.0.0.0 --port 8504.`,
      );
    }
    let data: any;
    try {
      data = await response.json();
    } catch {
      throw new Error(
        `Studio returned an unreadable response (${response.status}). Check the backend log and try again.`,
      );
    }
    if (!response.ok)
      throw new RequestError(
        data.message || `Server returned ${response.status}`,
        response.status,
      );
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
export async function completedProject(
  origin: string,
  job: Job,
): Promise<Project> {
  if (!job.model) throw new Error("Server did not return a model");
  const base = new URL(assetURL(origin, job.model)).pathname.replace(
    /\/[^/]+$/,
    "",
  );
  const manifest = await request(origin, base + "/mobile-manifest.json");
  const views: Record<string, Model> = {};
  for (const [key, raw] of Object.entries(manifest.views) as [string, any][]) {
    if (
      !["exterior", "interior", "cutaway"].includes(key) ||
      !/^[\w-]+\.glb$/.test(raw.file)
    )
      continue;
    if (Number.isFinite(raw.bytes) && raw.bytes > 48 * 1024 * 1024)
      throw new Error(
        "This model is too large for the mobile viewer. Rebuild with fewer details or a smaller house.",
      );
    fit(raw.bounds, 1);
    views[key] = {
      uri: assetURL(origin, base + "/" + raw.file),
      bounds: raw.bounds,
    };
  }
  if (!views.exterior)
    throw new Error(
      "Mobile export missing. Restart the updated backend and rebuild the scene.",
    );
  return {
    id: job.id,
    name: job.scene?.name || "My residence",
    created: Date.now(),
    origin,
    scene: job.scene,
    views,
  };
}
