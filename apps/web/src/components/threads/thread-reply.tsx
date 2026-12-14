import type { InferLiveObject } from "@live-state/sync";
import { Avatar } from "@workspace/ui/components/avatar";
import { RichText } from "@workspace/ui/components/blocks/tiptap";
import { safeParseJSON } from "@workspace/ui/lib/tiptap";
import { formatRelativeTime } from "@workspace/ui/lib/utils";
import type { schema } from "api/schema";

type Message = InferLiveObject<
  typeof schema.message,
  { author: { include: { user: true } } }
>;

export function ThreadReply({ message }: { message: Message }) {
  return (
    <div className="group relative flex items-start gap-2.5 rounded-md p-2 transition-[background-color] duration-200 hover:duration-0 hover:bg-background-tertiary/75">
      <Avatar
        variant="user"
        size="lg"
        fallback={message.author.name}
        src={message.author.user?.image}
      />
      <div className="flex flex-1 flex-col gap-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <p className="text-sm box-trim-both">{message.author.name}</p>
          <p className="text-xs text-foreground-secondary box-trim-both">
            {formatRelativeTime(message.createdAt as Date)}
          </p>
        </div>
        <RichText content={safeParseJSON(message.content)} />
      </div>
    </div>
  );
}
