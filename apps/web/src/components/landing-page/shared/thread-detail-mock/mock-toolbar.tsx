/* mirror: thread toolbar — apps/web/src/components/threads/thread-toolbar/index.tsx
 * fork: apps/web/src/components/threads/thread-toolbar/index.tsx @ d2ef5f42
 *   why: live-state threads, reply editor, navigate next
 * reuse: ToolbarActions, MockThreadReadPanel
 * state: from props — suggestion panel when there is a draft, or actions only
 * marketing: none — no AnimatePresence; panel always open when content present.
 */

import { ToolbarActions } from "~/components/threads/thread-toolbar/toolbar-actions";

import { MockThreadReadPanel } from "./mock-thread-read-panel";

const NOOP = () => {};

interface MockThreadToolbarProps {
  summary?: string;
  recommendation?: string;
  draft?: string;
}

export function MockThreadToolbar({
  summary,
  recommendation,
  draft,
}: MockThreadToolbarProps) {
  return (
    <div
      data-slot="thread-toolbar"
      className="w-full min-w-0 flex flex-col gap-2.5 items-center"
    >
      {summary && draft ? (
        <div
          data-slot="thread-toolbar-panel"
          className="w-full min-w-0 max-w-3xl origin-bottom overflow-hidden"
        >
          <MockThreadReadPanel
            summary={summary}
            recommendation={recommendation}
            draft={draft}
          />
        </div>
      ) : null}
      <ToolbarActions isReplying={false} onToggleReply={NOOP} onNext={NOOP} />
    </div>
  );
}
