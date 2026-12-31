import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Box,
  Check,
  ChevronDown,
  Layers3,
  ScanLine,
  Sparkles,
} from "lucide-react";

const services = [
  {
    icon: Sparkles,
    title: "AI design brief",
    description:
      "Turn your plot, room list and style preferences into a clear, reviewable home-design brief.",
  },
  {
    icon: Layers3,
    title: "Editable 2D floor plan",
    description:
      "Review room placement, adjust furniture and validate the layout before building the 3D view.",
  },
  {
    icon: Box,
    title: "Interactive 3D studio",
    description:
      "Explore exterior, interior and cutaway views, then adjust finishes and export your design.",
  },
  {
    icon: ScanLine,
    title: "Plan and quantity tools",
    description:
      "Upload an existing plan for approximate extraction, or review concept quantities and service layouts.",
  },
];

const steps = [
  ["01", "Describe your home", "Share plot dimensions, rooms and the look you want."],
  ["02", "Review the plan", "Check the brief and edit the proposed 2D room layout."],
  ["03", "Explore in 3D", "Build the visualization and inspect it from every angle."],
];

export default function PortfolioHome() {
  return (
    <main className="min-h-dvh bg-[#f3eee6] text-ink">
      <header className="sticky top-0 z-20 flex h-[70px] items-center justify-between border-b border-line bg-[#f7f2e9]/95 px-[clamp(18px,5vw,76px)] backdrop-blur">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Apna Ghar Studio home">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white">
            <span className="font-display text-[18px] font-bold">A</span>
          </span>
          <span className="font-display text-[14px] font-bold leading-tight">
            Apna Ghar<span className="block font-medium text-muted">Studio</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-3">
          <a
            href="#services"
            className="hidden rounded-xl px-3 py-2 text-[11px] font-semibold text-ink/75 hover:bg-white/70 sm:inline-flex"
          >
            Services
          </a>
          <Link
            href="/pricing"
            className="rounded-xl px-3 py-2 text-[11px] font-semibold text-ink/75 hover:bg-white/70"
          >
            Pricing
          </Link>
          <Link
            href="/studio"
            className="rounded-xl px-3 py-2 text-[11px] font-semibold text-ink/75 hover:bg-white/70"
          >
            Log in
          </Link>
          <Link
            href="/studio?mode=signup"
            className="rounded-xl bg-accent px-3.5 py-2.5 text-[10px] font-bold text-accent-ink shadow-sm hover:bg-accent-strong sm:px-4 sm:text-[11px]"
          >
            Get started <span className="hidden sm:inline">↗</span>
          </Link>
        </nav>
      </header>

      <section className="relative isolate min-h-[570px] overflow-hidden border-b border-[#d9cfbd] sm:min-h-[620px]">
        <Image
          src="/Modern Luxury Villa at Sunset.png"
          alt="Modern home exterior at sunset"
          fill
          priority
          sizes="100vw"
          className="absolute inset-0 -z-20 object-cover object-center"
        />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(243,238,230,.98)_0%,rgba(243,238,230,.9)_36%,rgba(243,238,230,.48)_65%,rgba(32,38,31,.12)_100%)]" />
        <div className="mx-auto flex min-h-[570px] max-w-[1440px] items-center px-[clamp(22px,7vw,104px)] py-16 sm:min-h-[620px]">
          <div className="max-w-[620px]">
            <p className="mb-4 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[2px] text-accent">
              <span className="h-px w-8 bg-[#c97850]" />
              A smarter way to shape your home
            </p>
            <h1 className="atelier-serif text-[clamp(46px,7vw,82px)] leading-[.98] text-[#292c27]">
              Your idea.
              <br />
              Your home.
              <br />
              <span className="text-accent">Designed together.</span>
            </h1>
            <p className="mt-5 max-w-[510px] text-[13px] leading-7 text-[#595b53] sm:text-[14px]">
              Describe your plot and the spaces you need. Review an AI-assisted
              brief, shape an editable floor plan and explore your home in 3D.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/studio?mode=signup"
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-3 text-[12px] font-bold text-white shadow-lg shadow-[#315737]/15 transition hover:bg-accent-strong"
              >
                Get started <ArrowRight size={15} />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-2 rounded-xl border border-[#b9b2a5] bg-white/55 px-5 py-3 text-[12px] font-semibold text-[#343a33] backdrop-blur transition hover:bg-white/85"
              >
                View plans
              </Link>
            </div>
            <p className="mt-4 text-[10px] text-[#72736b]">
              Create an account to start designing. No payment setup yet.
            </p>
          </div>
        </div>
        <a
          href="#services"
          className="absolute bottom-5 left-1/2 hidden -translate-x-1/2 items-center gap-1 text-[9px] font-semibold uppercase tracking-[1.4px] text-[#44493f]/80 sm:flex"
        >
          Explore services <ChevronDown size={13} />
        </a>
      </section>

      <section id="services" className="scroll-mt-20 px-5 py-16 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-[1160px]">
          <div className="max-w-[620px]">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[1.8px] text-[#c97850]">
              What we provide
            </p>
            <h2 className="atelier-serif text-[clamp(32px,4vw,48px)] leading-tight">
              From first sketch to a home you can explore.
            </h2>
            <p className="mt-3 max-w-[560px] text-[12px] leading-6 text-muted">
              One connected workflow to help you think through a residential
              design before taking it to a qualified building professional.
            </p>
          </div>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {services.map(({ icon: Icon, title, description }, index) => (
              <article
                key={title}
                className="atelier-card rounded-2xl p-5 transition hover:-translate-y-1 hover:border-accent/45"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#e8eee5] text-accent">
                  <Icon size={19} />
                </span>
                <p className="mt-5 text-[9px] font-bold uppercase tracking-[1.3px] text-[#c97850]">
                  0{index + 1}
                </p>
                <h3 className="mt-1 font-display text-[15px] font-bold">{title}</h3>
                <p className="mt-2 text-[11px] leading-[1.7] text-muted">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="border-y border-[#ddd3c4] bg-[#eee8de] px-5 py-16 sm:px-8 sm:py-20">
        <div className="mx-auto grid max-w-[1160px] gap-10 lg:grid-cols-[.85fr_1.15fr] lg:items-center">
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[1.8px] text-[#c97850]">
              How it works
            </p>
            <h2 className="atelier-serif text-[clamp(32px,4vw,48px)] leading-tight">
              Clear steps. Your decisions.
            </h2>
            <p className="mt-3 text-[12px] leading-6 text-muted">
              Start from a written brief or an existing floor-plan image. You
              review the direction before the 3D visualization is built.
            </p>
            <Link
              href="/studio?mode=signup"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-3 text-[11px] font-bold text-white hover:bg-accent-strong"
            >
              Create your account <ArrowRight size={14} />
            </Link>
          </div>
          <ol className="grid gap-3">
            {steps.map(([number, title, description], index) => (
              <li key={number} className="atelier-card flex gap-4 rounded-2xl p-4 sm:p-5">
                <span className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">
                  {number}
                </span>
                <div>
                  <h3 className="text-[13px] font-bold">{title}</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">
                    {description}
                  </p>
                </div>
                {index === 0 && <Check size={16} className="ml-auto text-accent" />}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-5 py-14 text-center sm:px-8 sm:py-16">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[1.8px] text-accent">
          Ready when you are
        </p>
        <h2 className="atelier-serif text-[clamp(30px,4vw,44px)]">
          Let&apos;s make room for your ideas.
        </h2>
        <Link
          href="/studio?mode=signup"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-3 text-[11px] font-bold text-white hover:bg-accent-strong"
        >
          Get started <ArrowRight size={14} />
        </Link>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-[clamp(20px,5vw,76px)] py-5 text-[10px] text-muted">
        <span>© Apna Ghar Studio</span>
        <div className="flex gap-4">
          <Link href="/pricing" className="hover:text-accent">Pricing</Link>
          <Link href="/studio" className="hover:text-accent">Log in</Link>
        </div>
      </footer>
    </main>
  );
}
