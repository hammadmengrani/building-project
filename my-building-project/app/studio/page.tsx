import type { Metadata } from "next";
import { Suspense } from "react";
import StudioGate from "@/components/studio/StudioGate";

export const metadata: Metadata = {
  title: "Studio | Apna Ghar",
  description: "Sign in to create and edit your home design.",
};

async function StudioContent({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const { mode } = await searchParams;
  return <StudioGate initialMode={mode === "signup" ? "signup" : "login"} />;
}

export default function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
          Loading account…
        </div>
      }
    >
      <StudioContent searchParams={searchParams} />
    </Suspense>
  );
}
