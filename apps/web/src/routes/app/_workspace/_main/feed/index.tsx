/**
 * /app/feed — PROTOTYPE. All data is mocked (components/feed/mock-loops.ts).
 * Start reading at components/feed/README.md, then machine.ts.
 */

import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { Button } from "@workspace/ui/components/button";
import {
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Workflow } from "lucide-react";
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
  staticData: {
    breadcrumb: "Feed",
  },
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
  const variant = search.variant ?? "ledger";
  const setVariant = useCallback(
    (v: CollapsedVariantId) =>
      navigate({ replace: true, search: (s) => ({ ...s, variant: v }) }),
    [navigate]
  );

  const { user } = getRouteApi("/app").useRouteContext();
  const [autoTimers, setAutoTimers] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(true);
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
    <>
      <CardHeader>
        <CardTitle>
          <WorkspaceBreadcrumbs />
        </CardTitle>
        <CardAction side="right">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={controlsOpen}
            onClick={() => setControlsOpen((open) => !open)}
          >
            <Workflow />
            State machine
          </Button>
        </CardAction>
      </CardHeader>
      <div className="flex min-h-0 flex-1">
        <CardContent className="overflow-y-auto py-10!">
          <FeedList
            loops={MOCK_LOOPS}
            cards={store.cards}
            variant={variant}
            userName={user.name}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onEvent={handleEvent}
          />
        </CardContent>
        {controlsOpen && (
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
        )}
      </div>
    </>
  );
}
