"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";

const StudioApp = dynamic(() => import("@/components/studio/StudioApp"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
      Loading studio…
    </div>
  ),
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <StudioApp />
    </Suspense>
  );
}
