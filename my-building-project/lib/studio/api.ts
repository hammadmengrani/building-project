"use client";

import { promptLogin } from "./session";
import type { JobResult } from "./types";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function api<T = Record<string, unknown>>(
  path: string,
  payload: unknown,
  token: string,
): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Token": token,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (res.status === 404) {
      throw new Error(
        "Purana server chal raha hai — naye endpoints available nahi. Terminal mein Ctrl+C karke ./realistic-studio/run.sh --port 8504 chalayein.",
      );
    }
    throw new Error(
      `Server ne JSON ke bajaye ${res.status} response diya. Server restart karein.`,
    );
  }
  if (!res.ok) {
    // The session ended: show the login window. (A wrong password is also 401.)
    if (res.status === 401 && !path.startsWith("/api/auth/")) promptLogin();
    throw new Error(
      typeof data.message === "string" ? data.message : "Request failed",
    );
  }
  return data as T;
}

/** POST with a freshly read token, which changes whenever the backend restarts. */
export async function studioPost<T = Record<string, unknown>>(
  path: string,
  payload: unknown,
): Promise<T> {
  let token: unknown;
  try {
    token = (await (await fetch("/api/config")).json()).token;
  } catch {
    throw new Error("Server se connection nahi ho saka. Backend chalu karein.");
  }
  return api<T>(path, payload, String(token));
}

export async function runJob(
  kind: string,
  payload: unknown,
  token: string,
  onStatus?: (result: JobResult) => void,
  interval = 1300,
): Promise<JobResult> {
  const created = await api<{ id: string }>(`/api/${kind}`, payload, token);
  for (;;) {
    await sleep(interval);
    const result = (await (
      await fetch(`/api/jobs/${created.id}`)
    ).json()) as JobResult;
    if (onStatus) onStatus(result);
    if (["complete", "failed", "needs_input"].includes(result.status)) {
      return result;
    }
  }
}

export async function fetchBoq(scene: unknown, token: string) {
  return api<Record<string, unknown>>("/api/boq", { scene }, token);
}

export async function fetchBoqCsv(scene: unknown, token: string) {
  const res = await fetch("/api/boq", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Token": token,
    },
    body: JSON.stringify({ scene, format: "csv" }),
  });
  if (!res.ok) {
    const text = await res.text();
    let message = "BOQ CSV download failed";
    try {
      const data = JSON.parse(text);
      if (typeof data.message === "string") message = data.message;
    } catch {
      if (text) message = text;
    }
    throw new Error(message);
  }
  return res.blob();
}

export async function runRaster2Seq(
  payload: {
    image?: string;
    plot_width_ft?: number;
    plot_length_ft?: number;
    use_docker?: boolean;
  },
  token: string,
  onStatus?: (result: JobResult) => void,
) {
  return runJob("raster2seq", payload, token, onStatus, 1000);
}
