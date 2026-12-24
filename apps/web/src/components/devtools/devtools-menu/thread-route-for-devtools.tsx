"use client";

import { useParams } from "@tanstack/react-router";

const THREAD_DETAIL_ROUTE = "/app/_workspace/_main/threads/$id/";

export const useThreadRouteRawParam = (): string | null => {
  // Always call useParams unconditionally. shouldThrow:false returns undefined
  // when the thread detail route is not matched, instead of throwing mid-hooks.
  const params = useParams({
    from: THREAD_DETAIL_ROUTE,
    shouldThrow: false,
  });

  return params?.id ?? null;
};
