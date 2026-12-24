import { createFileRoute } from "@tanstack/react-router";

import { StatusIndicator, StatusText } from "@/components/indicator";

export const Route = createFileRoute("/status-indicator")({
  component: RouteComponent,
});

const STATUSES = ["open", "closed"] as const;

function RouteComponent() {
  return (
    <div className="flex flex-col gap-8">
      <div className="text-lg">Status Indicator</div>
      <div className="flex flex-col gap-4">
        <div className="text-sm">With StatusText Component</div>
        <div className="border rounded-md p-4 flex flex-col gap-4 border-dashed">
          {STATUSES.map((status) => (
            <div key={status} className="flex items-center gap-3">
              <StatusIndicator status={status} />
              <StatusText status={status} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <div className="text-sm">Different Sizes (with className)</div>
        <div className="border rounded-md p-4 flex flex-col gap-4 border-dashed">
          {STATUSES.map((status) => (
            <div key={status} className="flex items-center gap-4">
              <StatusIndicator status={status} className="size-4" />
              <StatusIndicator status={status} className="size-6" />
              <StatusIndicator status={status} className="size-8" />
              <StatusIndicator status={status} className="size-10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
