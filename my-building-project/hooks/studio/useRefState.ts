"use client";

import { useCallback, useRef, useState } from "react";

export function useRefState<T>(initial: T) {
  const [value, setValue] = useState<T>(initial);
  const ref = useRef<T>(initial);
  const set = useCallback((next: T | ((previous: T) => T)) => {
    const computed =
      typeof next === "function"
        ? (next as (previous: T) => T)(ref.current)
        : next;
    ref.current = computed;
    setValue(computed);
  }, []);
  return [value, set, ref] as const;
}
