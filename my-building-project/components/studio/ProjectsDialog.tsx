"use client";

import {
  Check,
  FolderOpen,
  Folders,
  House,
  RefreshCw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { studioPost } from "@/lib/studio/api";

export type ProjectData = {
  scene: unknown;
  edits: unknown;
  prompt: string;
};

export type ProjectActions = {
  busy: boolean;
  getProject: () => ProjectData | null;
  onOpenProject: (project: ProjectData) => void;
  onProjectSaved: () => void;
};

type Item = { id: string; name: string; updated_at: string };
type Listing = {
  projects: Item[];
  plan: string;
  used: number;
  limit: number | null;
  plans: Record<string, number | null>;
};

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.message || "Server se connection nahi ho saka.");
  }
  return data as T;
}

const smallButton =
  "inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-[12px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-raised";

export default function ProjectsDialog({
  busy,
  getProject,
  onOpenProject,
  onProjectSaved,
  onClose,
}: ProjectActions & { onClose: () => void }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false);
  const hasDesign = !!getProject();
  const disabled = working || busy;
  const items = listing?.projects;
  const full = !!listing && listing.limit !== null && listing.used >= listing.limit;

  const load = async () => {
    setListing(await getJson<Listing>("/api/projects"));
  };

  useEffect(() => {
    let active = true;
    getJson<Listing>("/api/projects")
      .then((data) => {
        if (active) setListing(data);
      })
      .catch((caught: Error) => {
        if (active) setError(caught.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
    } finally {
      setWorking(false);
    }
  };

  const save = (target: { name: string } | { id: string }, message: string) =>
    run(async () => {
      const project = getProject();
      if (!project) throw new Error("Pehle koi design banayein ya load karein.");
      await studioPost("/api/projects", { ...project, ...target });
      onProjectSaved();
      setName("");
      setNotice(message);
      await load();
    });

  const saveNew = (event: FormEvent) => {
    event.preventDefault();
    void save({ name }, "Project save ho gaya.");
  };

  const open = (item: Item) =>
    run(async () => {
      const project = await getJson<ProjectData>(
        `/api/projects/${encodeURIComponent(item.id)}`,
      );
      onClose();
      onOpenProject(project);
    });

  const replace = (item: Item) => {
    if (window.confirm(`"${item.name}" ko current design se badal dein?`)) {
      void save({ id: item.id }, `"${item.name}" update ho gaya.`);
    }
  };

  const remove = (item: Item) => {
    if (!window.confirm(`"${item.name}" delete karein? Yeh wapas nahi aayega.`)) {
      return;
    }
    void run(async () => {
      await studioPost("/api/projects/delete", { id: item.id });
      setNotice("Project delete ho gaya.");
      await load();
    });
  };

  const percent =
    listing && listing.limit !== null
      ? Math.min(100, (listing.used / listing.limit) * 100)
      : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      // Keeps studio keyboard shortcuts from firing behind the dialog.
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-title"
        className="flex max-h-[90dvh] w-full max-w-[600px] flex-col overflow-hidden rounded-3xl border border-line bg-panel shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-line px-6 py-4 max-[520px]:px-4">
          <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-accent text-accent-ink">
            <Folders size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="projects-title"
              className="font-display text-[19px] font-bold leading-tight text-ink"
            >
              My Projects
            </h2>
            <p className="text-[12px] text-muted">
              Apne ghar ke designs yahan save karein
            </p>
          </div>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full text-muted transition hover:bg-raised hover:text-ink"
          >
            <X size={17} />
          </button>
        </div>

        <div className="min-h-0 space-y-5 overflow-y-auto px-6 py-5 max-[520px]:px-4">
          {listing && (
            <section className="rounded-2xl border border-line bg-raised/60 px-4 py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display text-[14px] font-bold capitalize text-ink">
                  {listing.plan} plan
                </span>
                <span className="text-[12px] text-muted">
                  {listing.limit === null
                    ? `${listing.used} projects (unlimited)`
                    : `${listing.used} / ${listing.limit} projects used`}
                </span>
              </div>
              {listing.limit !== null && (
                <div
                  aria-hidden="true"
                  className="mt-2.5 h-2 overflow-hidden rounded-full bg-line/70"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      full ? "bg-[#c97850]" : "bg-accent"
                    }`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
              {full && (
                <p className="mt-2.5 text-[12px] leading-relaxed text-[#9a5230]">
                  Limit poori ho gayi. Naya project save karne ke liye koi
                  project delete karein ya plan upgrade karein. Purane projects
                  Update ho sakte hain.
                </p>
              )}
            </section>
          )}

          {hasDesign && (
            <form onSubmit={saveNew} className="flex flex-wrap gap-2">
              <input
                aria-label="Project name"
                placeholder="Project ka naam"
                required
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="min-w-[180px] flex-1 rounded-xl border border-line bg-white px-3.5 py-3 text-[13px] text-ink"
              />
              <button
                type="submit"
                disabled={disabled || full}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-[13px] font-bold text-accent-ink shadow-sm transition hover:bg-accent-strong max-[520px]:w-full"
              >
                <Save size={15} />
                Save current design
              </button>
            </form>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl bg-accent/10 px-3.5 py-2.5 text-[12px] font-medium text-accent-strong"
            >
              <Check size={14} />
              {notice}
            </p>
          )}

          {!!items?.length && (
            <ul className="space-y-2.5">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white/70 p-3 transition hover:border-accent/45"
                >
                  <span className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
                    <House size={18} />
                  </span>
                  <span className="min-w-[120px] flex-1">
                    <span className="block truncate text-[14px] font-semibold text-ink">
                      {item.name}
                    </span>
                    <span className="block text-[11px] text-muted">
                      {new Date(item.updated_at).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </span>
                  <span className="ml-auto flex gap-1.5">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => void open(item)}
                      className={smallButton}
                    >
                      <FolderOpen size={13} /> Open
                    </button>
                    {hasDesign && (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => replace(item)}
                        className={smallButton}
                      >
                        <RefreshCw size={13} /> Update
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => remove(item)}
                      className={`${smallButton} hover:!border-red-300 hover:!text-red-700`}
                      aria-label={`Delete ${item.name}`}
                      title="Delete"
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {items?.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line px-4 py-7 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent/10 text-accent">
                <House size={22} />
              </span>
              <p className="mt-3 text-[14px] font-semibold text-ink">
                Abhi koi project save nahi.
              </p>
              <p className="mt-1 text-[12px] text-muted">
                {hasDesign
                  ? "Upar naam likh kar apna design save karein."
                  : "Design banane ya load karne ke baad yahan save kar sakte hain."}
              </p>
            </div>
          )}
          {!items && !error && (
            <p className="py-6 text-center text-[12px] text-muted">Loading…</p>
          )}

          {listing && (
            <section>
              <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-[1.2px] text-muted">
                Plans
              </h3>
              <div className="grid grid-cols-3 gap-2.5">
                {Object.entries(listing.plans).map(([plan, limit]) => (
                  <div
                    key={plan}
                    className={`rounded-2xl border px-3 py-3 text-center ${
                      plan === listing.plan
                        ? "border-accent bg-accent/10"
                        : "border-line bg-white/50"
                    }`}
                  >
                    <span className="block text-[12px] font-semibold capitalize text-ink">
                      {plan}
                    </span>
                    <span className="mt-1 block font-display text-[22px] font-bold leading-none text-accent">
                      {limit === null ? "∞" : limit}
                    </span>
                    <span className="mt-1 block text-[10px] text-muted">
                      {limit === null ? "Unlimited projects" : "projects"}
                    </span>
                    {plan === listing.plan && (
                      <span className="mt-2 inline-block rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-ink">
                        Current plan
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-2.5 text-center text-[11px] text-muted">
                Online payment abhi available nahi.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
