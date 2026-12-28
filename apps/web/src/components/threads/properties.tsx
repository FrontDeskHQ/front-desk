import type { InferLiveObject } from "@live-state/sync";
import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@workspace/ui/components/combobox";
import type { BaseItem } from "@workspace/ui/components/combobox";
import {
  PriorityIndicator,
  PriorityText,
  StatusIndicator,
  StatusText,
} from "@workspace/ui/components/indicator";
import type { schema } from "api/schema";
import { CircleUser } from "lucide-react";

import { mutate } from "~/lib/live-state";
import {
  getThreadLoops,
  getThreadPriority,
  getThreadStatus,
} from "~/utils/thread";
import type { includeThreadLoops } from "~/utils/thread";

type OrganizationUser = InferLiveObject<
  typeof schema.organizationUser,
  { user: true }
>;

type ThreadLoop = ReturnType<typeof getThreadLoops>[number];

interface PropertiesSectionProps {
  thread: InferLiveObject<
    typeof schema.thread,
    { concerns: typeof includeThreadLoops.concerns }
  >;
  organizationUsers: OrganizationUser[];
  captureThreadEvent: (
    eventName: string,
    properties?: Record<string, unknown>
  ) => void;
}

export function PropertiesSection({
  thread,
  organizationUsers,
  captureThreadEvent,
}: PropertiesSectionProps) {
  const status = getThreadStatus(thread);
  const priority = getThreadPriority(thread);
  const loops = getThreadLoops(thread);

  return (
    <div className="flex flex-col gap-2">
      <div className="text-muted-foreground text-xs">Properties</div>
      <div className="flex flex-col gap-1.5">
        <div className="text-sm px-1.5 max-w-40 h-6 w-full flex items-center gap-1.5">
          <div className="flex items-center justify-center size-4">
            <StatusIndicator status={status} />
          </div>
          <StatusText status={status} />
        </div>
        <div className="text-sm px-1.5 max-w-40 h-6 w-full flex items-center gap-1.5">
          <div className="flex items-center justify-center size-4">
            <PriorityIndicator priority={priority} />
          </div>
          <PriorityText priority={priority} />
        </div>
        {loops.map((loop, index) => (
          <div key={loop.id} className="flex flex-col">
            {/* With one, the thread's own title already says what it is. */}
            {loops.length > 1 && (
              <div className="truncate px-1.5 text-muted-foreground text-xs">
                {loop.title}
              </div>
            )}
            <OwnerPicker
              loop={loop}
              keybind={index === 0 ? "a" : undefined}
              organizationUsers={organizationUsers}
              captureThreadEvent={captureThreadEvent}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function OwnerPicker({
  loop,
  keybind,
  organizationUsers,
  captureThreadEvent,
}: Pick<PropertiesSectionProps, "captureThreadEvent" | "organizationUsers"> & {
  loop: ThreadLoop;
  keybind?: string;
}) {
  return (
    <Combobox
      items={organizationUsers.map(({ user, userId }) => ({
        label: user.name,
        value: userId,
      }))}
      value={loop.ownerUserId}
      onValueChange={(ownerUserId) => {
        if (!ownerUserId || ownerUserId === loop.ownerUserId) {
          return;
        }
        mutate.loop.assign({ loopId: loop.id, ownerUserId });
        captureThreadEvent("loop:owner_update", {
          loop_id: loop.id,
          new_owner_user_id: ownerUserId,
          old_owner_user_id: loop.ownerUserId,
        });
      }}
    >
      <ComboboxTrigger
        variant="unstyled"
        render={
          <ActionButton
            variant="ghost"
            size="sm"
            className="text-sm px-1.5 max-w-40 py-1 w-full justify-start"
            tooltip="Assign to"
            keybind={keybind}
          >
            <div className="flex items-center justify-center size-4">
              {loop.owner ? (
                <Avatar
                  variant="user"
                  size="md"
                  fallback={loop.owner.name}
                  src={loop.owner.image}
                />
              ) : (
                <CircleUser className="size-4 text-foreground-secondary" />
              )}
            </div>
            {loop.owner?.name ?? "No owner"}
          </ActionButton>
        }
      />
      <ComboboxContent className="w-48" side="left">
        <ComboboxInput placeholder="Search..." />
        <ComboboxEmpty />
        <ComboboxList>
          {(item: BaseItem) => (
            <ComboboxItem key={item.value} value={item.value}>
              <Avatar
                variant="user"
                size="md"
                fallback={item.label}
                src={
                  organizationUsers.find(({ userId }) => userId === item.value)
                    ?.user.image
                }
              />
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
