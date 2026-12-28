import { Avatar } from "@workspace/ui/components/avatar";
import { ChevronRight, User } from "lucide-react";

import { mutate } from "~/lib/live-state";

import type { Command, CommandPage } from "../../types";

interface AssignmentCommandsParams {
  /** The thread's loops. Assigning a thread assigns every one of them. */
  loops: { id: string; ownerUserId: string | null }[];
  orgUsers: {
    user: { image: string | null; name: string };
    userId: string;
  }[];
  user: { id: string };
}

export const createAssignmentCommands = ({
  loops,
  orgUsers,
  user,
}: AssignmentCommandsParams): {
  commands: Command[];
  assignUserPage: CommandPage;
} => {
  const assignTo = (ownerUserId: string) => {
    for (const loop of loops) {
      if (loop.ownerUserId !== ownerUserId) {
        mutate.loop.assign({ loopId: loop.id, ownerUserId });
      }
    }
  };
  const avatarOf = ({
    image,
    name,
  }: {
    image: string | null;
    name: string;
  }) => <Avatar variant="user" size="md" fallback={name} src={image} />;
  const assignUserPage: CommandPage = {
    commands: orgUsers.map(({ user: member, userId }) => ({
      checked:
        loops.length > 0 &&
        loops.every(({ ownerUserId }) => ownerUserId === userId),
      icon: avatarOf(member),
      id: userId,
      label: member.name,
      onSelect: () => assignTo(userId),
    })),
    icon: <User />,
    id: "assign-user",
    label: "Assign to user",
  };
  // A thread nobody asked anything on is in no loop, so there is nothing to own.
  if (loops.length === 0) {
    return { assignUserPage, commands: [] };
  }

  const commands: Command[] = [
    {
      icon: <User />,
      id: "assign-to",
      label: "Assign to...",
      pageId: "assign-user",
      shortcut: "a",
    },
    {
      icon: <User />,
      id: "quick-self-assign",
      label: "Self assign",
      onSelect: () => assignTo(user.id),
    },
    ...orgUsers.map(
      ({ user: member, userId }) =>
        ({
          icon: avatarOf(member),
          id: `quick-assign-to-${userId}`,
          keywords: [member.name, "assign to", "user"],
          label: (
            <div className="flex items-center gap-0.5 text-foreground-secondary">
              Assign to <ChevronRight />
              <div className="text-foreground-primary">{member.name}</div>
            </div>
          ),
          onSelect: () => assignTo(userId),
          visible: (state) => !!state.search,
        }) satisfies Command
    ),
  ];

  return { assignUserPage, commands };
};
