import { useLiveQuery } from "@live-state/sync/client";
import { useNavigate } from "@tanstack/react-router";
import type { JSONContent } from "@workspace/ui/components/blocks/tiptap";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";

import { query } from "~/lib/live-state";
import { buildThreadParam } from "~/utils/thread";

import { ReplyEditor } from "./reply-editor";
import { ToolbarActions } from "./toolbar-actions";

interface ThreadToolbarProps {
  threadId: string;
  organizationId: string | undefined;
  user: { id: string; name: string; image?: string | null };
  captureThreadEvent: (
    eventName: string,
    properties?: Record<string, unknown>
  ) => void;
}

export const ThreadToolbar = ({
  threadId,
  organizationId,
  user,
  captureThreadEvent,
}: ThreadToolbarProps) => {
  const navigate = useNavigate();
  const [isReplying, setIsReplying] = useState(false);
  const [replyDraft, setReplyDraft] = useState<JSONContent[]>([]);

  const threads = useLiveQuery(
    query.thread
      .where({
        deletedAt: null,
        organizationId,
      })
      .orderBy("createdAt", "desc")
  );

  const handleNext = () => {
    if (!threads || threads.length === 0) {
      return;
    }

    const currentIndex = threads.findIndex((t) => t.id === threadId);
    const nextIndex = currentIndex + 1;

    if (nextIndex < threads.length && nextIndex) {
      navigate({
        params: { id: buildThreadParam(threads[nextIndex]) },
        to: "/app/threads/$id",
      });
    } else {
      toast("No more threads");
    }
  };

  return (
    <div
      data-slot="thread-toolbar"
      className="w-full min-w-0 flex flex-col gap-2.5 items-center"
    >
      <AnimatePresence>
        {isReplying ? (
          <motion.div
            data-slot="thread-toolbar-panel"
            initial={{ opacity: 0, scale: 0.9, maxWidth: 576 }}
            animate={{ opacity: 1, scale: 1, maxWidth: 768 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.15, ease: "easeInOut" }}
            className="w-full min-w-0 origin-bottom overflow-hidden bg-background-tertiary rounded-md border border-input"
          >
            <ReplyEditor
              organizationId={organizationId}
              threadId={threadId}
              user={user}
              captureThreadEvent={captureThreadEvent}
              value={replyDraft}
              onValueChange={setReplyDraft}
              onSubmitted={() => {
                setReplyDraft([]);
                setIsReplying(false);
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
      <ToolbarActions
        isReplying={isReplying}
        onToggleReply={() => setIsReplying((current) => !current)}
        onNext={handleNext}
      />
    </div>
  );
};
