"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Eye, EyeOff, House } from "lucide-react";
import { passwordRules } from "@/lib/studio/auth";
import { setLoggedIn } from "@/lib/studio/session";
import { studioPost } from "@/lib/studio/api";

const StudioApp = dynamic(() => import("@/components/studio/StudioApp"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
      Loading studio…
    </div>
  ),
});

type Mode = "login" | "signup";
type AuthState = "checking" | "guest" | "signed-in";

export default function StudioGate({ initialMode }: { initialMode: Mode }) {
  const [authState, setAuthState] = useState<AuthState>("checking");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/me", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok) {
          setError(
            typeof data?.message === "string"
              ? data.message
              : "Account service se connection nahi ho saka.",
          );
          setAuthState("guest");
          return;
        }
        const signedIn = Boolean(data?.user);
        setLoggedIn(signedIn);
        setAuthState(signedIn ? "signed-in" : "guest");
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "Account service se connection nahi ho saka.",
        );
        setAuthState("guest");
      });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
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
      await studioPost(`/api/auth/${mode}`, { email, password });
      setLoggedIn(true);
      setAuthState("signed-in");
      setEmail("");
      setPassword("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Request failed");
    } finally {
      setWorking(false);
    }
  };

  if (authState === "signed-in") {
    return <StudioApp initialStudio />;
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#f3eee6] px-4 py-10 text-ink">
      <section className="w-full max-w-[430px]">
        <Link href="/" className="mb-6 inline-flex items-center gap-2 text-[11px] font-semibold text-muted hover:text-accent">
          <ArrowLeft size={14} /> Back to home
        </Link>
        <div className="atelier-card rounded-3xl p-6 sm:p-8">
          <Link href="/" className="mb-6 inline-flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent text-white">
              <House size={20} />
            </span>
            <span className="font-display text-[14px] font-bold leading-tight">
              Apna Ghar<span className="block font-medium text-muted">Studio</span>
            </span>
          </Link>

          {authState === "checking" ? (
            <div role="status" className="py-8 text-center text-[12px] text-muted">
              Checking your account…
            </div>
          ) : (
            <>
              <p className="mb-2 text-[9px] font-bold uppercase tracking-[1.7px] text-accent">
                {mode === "signup" ? "Start designing" : "Welcome back"}
              </p>
              <h1 className="atelier-serif text-[32px] leading-tight">
                {mode === "signup" ? "Create your account" : "Log in to your studio"}
              </h1>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                {mode === "signup"
                  ? "Sign up to start a design and save your projects."
                  : "Log in to continue to your home design workspace."}
              </p>

              <form onSubmit={submit} className="mt-6 space-y-3.5">
                <label className="block text-[11px] font-semibold text-ink/80">
                  Email
                  <input
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-[13px] outline-none focus:border-accent"
                  />
                </label>
                <label className="block text-[11px] font-semibold text-ink/80">
                  Password
                  <span className="relative mt-1.5 block">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      maxLength={128}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="w-full rounded-xl border border-line bg-white px-3 py-3 pr-12 text-[13px] outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted hover:bg-raised"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                </label>

                {mode === "signup" && (
                  <ul className="grid grid-cols-2 gap-1 text-[10px]">
                    {passwordRules.map(([rule, passes]) => (
                      <li
                        key={rule}
                        className={passes(password) ? "font-semibold text-accent" : "text-muted"}
                      >
                        {passes(password) ? "✓" : "○"} {rule}
                      </li>
                    ))}
                  </ul>
                )}
                {error && (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[11px] leading-relaxed text-red-800">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={working}
                  className="w-full rounded-xl bg-accent px-4 py-3 text-[12px] font-bold text-white transition hover:bg-accent-strong disabled:opacity-60"
                >
                  {working
                    ? "Please wait…"
                    : mode === "signup"
                      ? "Create account"
                      : "Log in"}
                </button>
              </form>

              <button
                type="button"
                onClick={() => {
                  setMode((value) => value === "login" ? "signup" : "login");
                  setError("");
                }}
                className="mt-5 w-full text-center text-[11px] font-semibold text-accent hover:text-accent-strong"
              >
                {mode === "login"
                  ? "Account nahi hai? Sign up karein"
                  : "Account pehle se hai? Log in karein"}
              </button>
            </>
          )}
        </div>
        <p className="mt-4 text-center text-[9px] leading-relaxed text-muted">
          Account creation and sign-in need the database service to be configured.
        </p>
      </section>
    </main>
  );
}
