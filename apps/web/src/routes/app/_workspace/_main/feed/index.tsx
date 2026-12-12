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
import { useState } from "react";

import { FeedList } from "~/components/feed/feed-list";
import { MachineControls } from "~/components/feed/machine-controls";
import { MOCK_LOOPS } from "~/components/feed/mock-loops";
import { useFeed } from "~/components/feed/use-feed";
import { WorkspaceBreadcrumbs } from "~/components/workspace-breadcrumbs";

export const Route = createFileRoute("/app/_workspace/_main/feed/")({
  component: FeedPage,
  staticData: {
    breadcrumb: "Feed",
  },
});

function FeedPage() {
  const { user } = getRouteApi("/app").useRouteContext();
  const [autoTimers, setAutoTimers] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const store = useFeed(MOCK_LOOPS, { autoTimers });
  const handleEvent = store.send;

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
        <CardContent className="overflow-y-auto py-10! [scrollbar-gutter:stable]">
          <FeedList
            loops={MOCK_LOOPS}
            cards={store.cards}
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
            autoTimers={autoTimers}
            onAutoTimersChange={setAutoTimers}
          />
        )}
      </div>
    </>
  );
}
