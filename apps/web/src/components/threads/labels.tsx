import { LabelBadge } from "@workspace/ui/components/label-badge";

import { getThreadLabels } from "~/utils/thread";

export function LabelsSection({
  thread,
}: {
  thread: Parameters<typeof getThreadLabels>[0];
}) {
  const labels = getThreadLabels(thread);

  return (
    <div className="flex flex-col gap-2">
      <div className="text-foreground-secondary text-xs">Labels</div>
      {labels.length > 0 ? (
        <div className="flex items-center gap-2 flex-wrap px-1.5">
          {labels.map((label) => (
            <LabelBadge key={label.id} name={label.name} color={label.color} />
          ))}
        </div>
      ) : (
        <div className="text-foreground-secondary text-sm px-1.5">
          No labels
        </div>
      )}
    </div>
  );
}
