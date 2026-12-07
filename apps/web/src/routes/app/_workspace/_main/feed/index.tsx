/**
 * /app/feed — PROTOTYPE. All data is mocked (components/feed/mock-loops.ts).
 * Start reading at components/feed/README.md, then machine.ts.
 */

import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { COLLAPSED_VARIANTS } from "~/components/feed/collapsed-card-variants";
import type { CollapsedVariantId } from "~/components/feed/collapsed-card-variants";
import { FeedList } from "~/components/feed/feed-list";
import { MachineControls } from "~/components/feed/machine-controls";
import { MOCK_LOOPS } from "~/components/feed/mock-loops";
import { useFeed } from "~/components/feed/use-feed";
import { WorkspaceBreadcrumbs } from "~/components/workspace-breadcrumbs";

interface FeedSearch {
  variant?: CollapsedVariantId;
}

const VARIANT_IDS = COLLAPSED_VARIANTS.map((v) => v.id) as string[];

export const Route = createFileRoute("/app/_workspace/_main/feed/")({
  component: FeedPage,
  validateSearch: (search: Record<string, unknown>): FeedSearch => ({
    variant:
      typeof search.variant === "string" && VARIANT_IDS.includes(search.variant)
        ? (search.variant as CollapsedVariantId)
        : undefined,
  }),
});

function FeedPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const variant = search.variant ?? "line";
  const setVariant = useCallback(
    (v: CollapsedVariantId) =>
      navigate({ replace: true, search: (s) => ({ ...s, variant: v }) }),
    [navigate]
  );

  const [autoTimers, setAutoTimers] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const store = useFeed(MOCK_LOOPS, { autoTimers });
  const handleEvent = store.send;

  // Keys 1-5 switch the collapsed variant.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) {
        return;
      }
      const index = Number(e.key) - 1;
      const next = COLLAPSED_VARIANTS[index];
      if (next) {
        setVariant(next.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setVariant]);

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2 border-b py-4 pl-2.5 pr-6">
          <WorkspaceBreadcrumbs className="mt-0.5" />
          <div>
            <h1 className="text-lg font-semibold">Feed</h1>
            <p className="text-sm text-foreground-secondary">
              Prototype · mocked data · collapsed cards only
            </p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-6 py-6">
            <FeedList
              loops={MOCK_LOOPS}
              cards={store.cards}
              variant={variant}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onEvent={handleEvent}
            />
          </div>
        </div>
      </div>
      <MachineControls
        loops={MOCK_LOOPS}
        store={store}
        selectedId={selectedId}
        onSelect={setSelectedId}
        variant={variant}
        onVariantChange={setVariant}
        autoTimers={autoTimers}
        onAutoTimersChange={setAutoTimers}
      />
    </div>
  );
}
