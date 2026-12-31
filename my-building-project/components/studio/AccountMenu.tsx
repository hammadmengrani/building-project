"use client";

import { Eye, EyeOff, Folders, LogIn, LogOut, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { studioPost } from "@/lib/studio/api";
import { LOGIN_REQUIRED, setLoggedIn } from "@/lib/studio/session";
import ProjectsDialog, { type ProjectActions } from "./ProjectsDialog";

type User = { email: string; plan: string };
type Mode = "login" | "signup";

const passwordRules = [
  ["8+ characters", (value: string) => value.length >= 8],
  ["Capital letter", (value: string) => /[A-Z]/.test(value)],
  ["Small letter", (value: string) => /[a-z]/.test(value)],
  ["Number", (value: string) => /[0-9]/.test(value)],
] as const;

const buttonStyle =
  "inline-flex items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-[11px] font-medium text-ink/90 transition hover:border-accent/45 hover:bg-raised";
const fieldStyle =
  "mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-[13px] text-ink";

export default function AccountMenu(projects: ProjectActions) {
  const [showProjects, setShowProjects] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.user) {
          setUser(data.user);
          setOpen(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setLoggedIn(!!user);
  }, [user]);

  useEffect(() => {
    const show = () => {
      setUser(null);
      setShowProjects(false);
      setMode("login");
      setOpen(true);
    };
    window.addEventListener(LOGIN_REQUIRED, show);
    return () => window.removeEventListener(LOGIN_REQUIRED, show);
  }, []);

  const close = () => {
    setOpen(false);
    setPassword("");
    setShowPassword(false);
    setError("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      if (
        mode === "signup" &&
        !passwordRules.every(([, passes]) => passes(password))
      ) {
        throw new Error("Password ki sab shartein poori karein.");
      }
      const data = await studioPost<{ user: User }>(`/api/auth/${mode}`, {
        email,
        password,
      });
      setUser(data.user);
      setEmail("");
      close();
      setMode("login");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
    } finally {
      setWorking(false);
    }
  };

  const logOut = async () => {
    setWorking(true);
    try {
      await studioPost("/api/auth/logout", {});
      setUser(null);
      // Back to a clean home page. Unsaved work still triggers the browser's warning.
      window.location.reload();
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : "Log out failed");
    } finally {
      setWorking(false);
    }
  };

  if (user) {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowProjects(true)}
          className={buttonStyle}
          aria-label="My Projects"
        >
          <Folders size={13} className="text-muted" />
          <span className="max-[1000px]:hidden">My Projects</span>
        </button>
        {showProjects && (
          <ProjectsDialog
            {...projects}
            onClose={() => setShowProjects(false)}
          />
        )}
        <span
          className="max-w-[170px] truncate text-[11px] font-medium text-muted max-[900px]:hidden"
          title={user.email}
        >
          {user.email}
        </span>
        <button
          type="button"
          onClick={() => void logOut()}
          disabled={working}
          className={buttonStyle}
          title={`Log out (${user.email})`}
          aria-label="Log out"
        >
          <LogOut size={13} className="text-muted" />
          <span className="max-[900px]:hidden">Log out</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonStyle}
        aria-label="Log in"
      >
        <LogIn size={13} className="text-muted" />
        <span className="max-[520px]:hidden">Log in</span>
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            // Keeps studio keyboard shortcuts from firing behind the dialog.
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") close();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="account-title"
              className="w-full max-w-[380px] rounded-2xl border border-line bg-panel p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2
                  id="account-title"
                  className="font-display text-[17px] font-bold text-ink"
                >
                  {mode === "login" ? "Log in" : "Create account"}
                </h2>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="rounded-lg border border-line bg-raised p-2 text-ink/75 transition hover:border-accent/40 hover:text-ink"
                >
                  <X size={14} />
                </button>
              </div>

              <form onSubmit={submit} className="mt-4 space-y-3">
                <label className="block text-[11px] font-semibold text-muted">
                  Email
                  <input
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className={fieldStyle}
                  />
                </label>
                <label className="block text-[11px] font-semibold text-muted">
                  Password
                  <span className="relative block">
                    <input
                      type={showPassword ? "text" : "password"}
                      name="password"
                      required
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      maxLength={128}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      // Edge adds its own eye; ours works in every browser.
                      className={`${fieldStyle} pr-11 [&::-ms-reveal]:hidden`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      aria-pressed={showPassword}
                      className="absolute right-2 top-1/2 mt-0.5 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:bg-raised hover:text-ink"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                </label>
                {mode === "signup" && (
                  <ul className="grid grid-cols-2 gap-1 text-[11px]">
                    {passwordRules.map(([text, passes]) => (
                      <li
                        key={text}
                        className={
                          passes(password)
                            ? "font-semibold text-accent"
                            : "text-muted"
                        }
                      >
                        {passes(password) ? "✓" : "○"} {text}
                      </li>
                    ))}
                  </ul>
                )}
                {error && (
                  <p role="alert" className="text-[12px] text-red-700">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={working}
                  className="w-full rounded-xl bg-accent px-4 py-2.5 text-[12px] font-bold text-accent-ink shadow-sm transition hover:bg-accent-strong"
                >
                  {working
                    ? "Please wait…"
                    : mode === "login"
                      ? "Log in"
                      : "Sign up"}
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setMode(mode === "login" ? "signup" : "login");
                  setError("");
                }}
                className="mt-4 w-full text-center text-[11px] font-medium text-accent hover:text-accent-strong"
              >
                {mode === "login"
                  ? "Account nahi hai? Sign up karein"
                  : "Account pehle se hai? Log in karein"}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
