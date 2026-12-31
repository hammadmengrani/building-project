import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, House } from "lucide-react";

export const metadata: Metadata = {
  title: "Pricing | Apna Ghar Studio",
  description: "Compare Apna Ghar Studio plans and project limits.",
};

const plans = [
  {
    name: "Free",
    limit: "3",
    detail: "saved projects",
    description: "Explore the design workflow and keep a few home concepts.",
    featured: false,
  },
  {
    name: "Pro",
    limit: "20",
    detail: "saved projects",
    description: "Room for ongoing designs and more project iterations.",
    featured: true,
  },
  {
    name: "Business",
    limit: "Unlimited",
    detail: "saved projects",
    description: "A larger workspace for teams and frequent design work.",
    featured: false,
  },
];

export default function PricingPage() {
  return (
    <main className="min-h-dvh bg-[#f3eee6] text-ink">
      <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-line bg-[#f7f2e9]/95 px-[clamp(20px,5vw,76px)] backdrop-blur">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-white">
            <House size={19} />
          </span>
          <span className="font-display text-[14px] font-bold leading-tight">
            Apna Ghar<span className="block font-medium text-muted">Studio</span>
          </span>
        </Link>
        <nav className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold text-ink/75 hover:bg-white/70"
          >
            <ArrowLeft size={13} /> Home
          </Link>
          <Link
            href="/studio?mode=signup"
            className="rounded-xl bg-accent px-4 py-2.5 text-[11px] font-bold text-accent-ink hover:bg-accent-strong"
          >
            Get started
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-[1120px] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-[650px] text-center">
          <p className="mb-3 text-[10px] font-bold uppercase tracking-[2px] text-accent">
            Simple project limits
          </p>
          <h1 className="atelier-serif text-[clamp(38px,6vw,58px)] leading-[1.02]">
            Pricing that fits your workflow.
          </h1>
          <p className="mx-auto mt-4 max-w-[540px] text-[13px] leading-7 text-muted">
            Choose a workspace by the number of saved designs you need. Plan
            limits are shown below; paid prices and online checkout are not
            available yet.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {plans.map((plan) => (
            <article
              key={plan.name}
              className={`relative flex flex-col rounded-3xl border p-6 ${
                plan.featured
                  ? "border-accent bg-[#eaf0e6] shadow-[0_20px_60px_rgba(46,78,48,0.12)]"
                  : "border-line bg-[#fbf8f2]"
              }`}
            >
              {plan.featured && (
                <span className="absolute right-5 top-5 rounded-full bg-accent px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-white">
                  Popular
                </span>
              )}
              <h2 className="font-display text-[20px] font-bold">{plan.name}</h2>
              <p className="mt-2 min-h-[40px] max-w-[240px] text-[11px] leading-relaxed text-muted">
                {plan.description}
              </p>
              <p className="mt-7 font-display text-[34px] font-bold leading-none">
                {plan.limit}
              </p>
              <p className="mt-1 text-[11px] text-muted">{plan.detail}</p>
              <div className="my-6 h-px bg-line" />
              <ul className="mb-7 grid gap-3 text-[11px] text-ink/80">
                <li className="flex items-center gap-2">
                  <Check size={14} className="text-accent" /> AI-assisted design brief
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} className="text-accent" /> Editable 2D floor plan
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} className="text-accent" /> 3D design workspace
                </li>
              </ul>
              <Link
                href="/studio?mode=signup"
                className={`mt-auto inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-[11px] font-bold ${
                  plan.featured
                    ? "bg-accent text-white hover:bg-accent-strong"
                    : "border border-line bg-white/65 hover:border-accent/50"
                }`}
              >
                Get started <ArrowRight size={14} />
              </Link>
            </article>
          ))}
        </div>

        <p className="mx-auto mt-6 max-w-[680px] text-center text-[10px] leading-relaxed text-muted">
          Paid plan prices, upgrades and online payments are not configured yet.
          Current plan limits are displayed for reference and do not represent a
          purchase offer.
        </p>
      </section>
    </main>
  );
}
