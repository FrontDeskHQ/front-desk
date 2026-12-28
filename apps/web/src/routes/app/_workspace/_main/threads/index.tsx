import type { InferLiveObject } from "@live-state/sync";
import { useLiveQuery } from "@live-state/sync/client";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Avatar } from "@workspace/ui/components/avatar";
import { Filter } from "@workspace/ui/components/blocks/filter";
import type {
  FilterOptions,
  FilterValue,
} from "@workspace/ui/components/blocks/filter";
import { Button } from "@workspace/ui/components/button";
import {
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Composite, CompositeItem } from "@workspace/ui/components/composite";
import {
  PriorityIndicator,
  priorityText,
  StatusIndicator,
  statusText,
} from "@workspace/ui/components/indicator";
import { LabelBadge } from "@workspace/ui/components/label-badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { getFirstTextContent, safeParseJSON } from "@workspace/ui/lib/tiptap";
import { formatRelativeTime } from "@workspace/ui/lib/utils";
import type { schema } from "api/schema";
import { useAtomValue } from "jotai/react";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CircleUser,
  PackageOpen,
  Settings2,
} from "lucide-react";
import { useRef, useState } from "react";

import { WorkspaceBreadcrumbs } from "~/components/workspace-breadcrumbs";
import { activeOrganizationAtom } from "~/lib/atoms";
import { query } from "~/lib/live-state";
import { seo } from "~/utils/seo";
import {
  buildThreadParam,
  getThreadLabels,
  getThreadOwners,
  getThreadPriority,
  getThreadStatus,
  includeThreadLoops,
  sortByPriority,
} from "~/utils/thread";

function ThreadsList() {
  const currentOrg = useAtomValue(activeOrganizationAtom) || undefined;

  const organization = useLiveQuery(
    query.organization
      .where({ id: currentOrg?.id })
      .include({ integrations: true, threads: true })
  )?.[0];

  const hasIntegrations = (organization?.integrations?.length ?? 0) > 0;

  const organizationUsers = useLiveQuery(
    query.organizationUser
      .where({ organizationId: organization?.id })
      .include({ user: true })
  );

  const [filter, setFilter] = useState<FilterValue>({});

  const hasFilters = !!Object.keys(filter).length;

  const orderByOptions = [
    { label: "Created", value: "createdAt" },
    { label: "Last message", value: "updatedAt" }, // TODO fix when live-state supports deep sorting
    { label: "Priority", value: "priority" },
  ];

  let threadsQuery = query.thread.where({
    deletedAt: null,
    organizationId: organization?.id,
  });

  // Owner, status and priority come from the thread's loops, so they can't be part of
  // the query; they are applied to the result below.
  const {
    owner: ownerFilter = [],
    priority: priorityFilter = [],
    status: statusFilter = [],
    ...columnFilters
  } = filter;

  if (Object.values(columnFilters).some((values) => values.length > 0)) {
    threadsQuery = threadsQuery.where(
      Object.fromEntries(
        Object.entries(columnFilters).map(([key, values]) => [
          key,
          { $in: values },
        ])
      )
    );
  }

  const filterOptions: FilterOptions = {
    owner: {
      icon: <CircleUser className="size-4" />,
      key: "owner",
      label: "Owner",
      options: (organizationUsers ?? []).map((user) => ({
        label: user.user.name,
        value: user.userId,
        icon: <Avatar variant="user" size="md" fallback={user.user.name} />,
      })),
    },
    priority: {
      icon: <PriorityIndicator priority={2} />,
      key: "priority",
      label: "Priority",
      options: Object.entries(priorityText).map(([priorityKey, value]) => {
        const priority = Number(priorityKey);
        return {
          label: value,
          value: priority,
          icon: <PriorityIndicator priority={priority} />,
        };
      }),
    },
    status: {
      icon: <StatusIndicator status="open" />,
      key: "status",
      label: "Status",
      options: (["open", "closed"] as const).map((status) => ({
        label: statusText[status],
        value: status,
        icon: <StatusIndicator status={status} />,
      })),
    },
  };

  const [orderBy, setOrderBy] = useState<string>("createdAt");
  const [orderDirection, setOrderDirection] = useState<"asc" | "desc">("desc");

  const sortsByPriority = orderBy === "priority";

  const matchingThreads = useLiveQuery(
    threadsQuery
      .include({
        author: true,
        messages: { include: { author: true } },
        ...includeThreadLoops,
      })
      .orderBy(
        sortsByPriority
          ? "createdAt"
          : (orderBy as keyof InferLiveObject<typeof schema.thread>),
        sortsByPriority ? "desc" : orderDirection
      )
  );

  const filteredThreads = matchingThreads.filter(
    (thread) =>
      (statusFilter.length === 0 ||
        statusFilter.includes(getThreadStatus(thread))) &&
      (priorityFilter.length === 0 ||
        priorityFilter.includes(getThreadPriority(thread))) &&
      (ownerFilter.length === 0 ||
        getThreadOwners(thread).some(({ id }) => ownerFilter.includes(id)))
  );
  const threads = sortsByPriority
    ? sortByPriority(filteredThreads, orderDirection)
    : filteredThreads;

  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: threads.length,
    estimateSize: () => 72,
    getItemKey: (index) => threads[index]?.id,
    getScrollElement: () => parentRef.current,
    overscan: 10,
  });

  if (!organization) {
    return null;
  }

  return (
    <>
      <CardHeader>
        <CardTitle className="gap-4">
          <WorkspaceBreadcrumbs />
          <Filter
            options={filterOptions}
            value={filter}
            onValueChange={setFilter}
          />
        </CardTitle>
        <CardAction side="right">
          {/* TODO: Implement search functionality when live-state supports full text search */}
          {/* <Search placeholder="Search" /> */}

          <Popover>
            <PopoverTrigger>
              <Button variant="ghost" size="sm">
                <Settings2 />
                Display
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="p-4 flex flex-col gap-4"
              positionerProps={{ align: "end" }}
            >
              <div className="flex w-full items-center gap-2">
                <div className="mr-auto">Order by</div>
                <Select
                  value={orderBy}
                  onValueChange={(value) => setOrderBy(value as string)}
                  items={orderByOptions}
                >
                  <SelectTrigger className="w-48" data-size="sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {orderByOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setOrderDirection(
                            orderDirection === "asc" ? "desc" : "asc"
                          )
                        }
                        className="size-8"
                      >
                        {orderDirection === "asc" ? (
                          <ArrowDownWideNarrow />
                        ) : (
                          <ArrowUpNarrowWide />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Change order direction</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            </PopoverContent>
          </Popover>
        </CardAction>
      </CardHeader>
      <CardContent className="overflow-hidden p-0 gap-0">
        {!threads.length && (
          <div className="text-foreground-secondary flex flex-col items-center justify-center gap-4 m-auto flex-1 p-4">
            <PackageOpen className="size-24 stroke-[0.75]" />
            <p className="text-lg">No threads found</p>
            {hasFilters ? (
              <Button variant="outline" size="sm" onClick={() => setFilter({})}>
                Clear filters
              </Button>
            ) : hasIntegrations ? (
              <p>Look at the bright side, no one had a problem yet.</p>
            ) : (
              <>
                <p>Looks like you don't have any integrations set up</p>
                <Button
                  render={
                    <Link to="/app/settings/organization/integration">
                      Set up new channels
                    </Link>
                  }
                />
              </>
            )}
          </div>
        )}
        {threads.length > 0 && (
          <div ref={parentRef} className="overflow-y-auto flex-1 p-4">
            <Composite
              className="gap-0 items-center"
              orientation="vertical"
              itemCount={threads.length}
              scrollElement={parentRef}
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                position: "relative",
                width: "100%",
              }}
            >
              {virtualizer.getVirtualItems().map((virtualItem) => {
                const thread = threads[virtualItem.index];
                if (!thread) {
                  return null;
                }

                return (
                  <CompositeItem
                    key={thread.id}
                    itemId={String(virtualItem.index)}
                    ref={virtualizer.measureElement}
                    data-index={virtualItem.index}
                    render={
                      <Link
                        to="/app/threads/$id"
                        params={{ id: buildThreadParam(thread) }}
                      />
                    }
                    className="max-w-5xl flex flex-col p-3 gap-2 mx-auto data-[active=true]:bg-muted"
                    style={{
                      left: 0,
                      position: "absolute",
                      right: 0,
                      top: 0,
                      transform: `translateY(${virtualItem.start}px)`,
                    }}
                  >
                    <div className="flex justify-between">
                      <div className="flex items-center gap-2">
                        {thread?.shortId !== null && (
                          <span className="text-foreground-secondary text-sm tabular-nums">
                            #{thread.shortId}
                          </span>
                        )}
                        <Avatar
                          variant="user"
                          size="md"
                          fallback={thread?.author?.name}
                        />
                        <div>{thread?.name}</div>
                      </div>
                      {/* TODO fix overflow issues with labels */}
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 mr-1 max-w-48 md:max-w-sm lg:max-w-md overflow-hidden">
                          {getThreadLabels(thread).map((label) => (
                            <LabelBadge
                              key={label.id}
                              name={label.name}
                              color={label.color}
                            />
                          ))}
                        </div>
                        {getThreadOwners(thread).length === 0 && (
                          <CircleUser className="size-4" />
                        )}
                        {getThreadOwners(thread).map(({ id, image, name }) => (
                          <Avatar
                            key={id}
                            variant="user"
                            size="md"
                            fallback={name}
                            src={image}
                          />
                        ))}
                        <PriorityIndicator
                          priority={getThreadPriority(thread)}
                        />
                        <span className="sr-only">
                          Priority: {priorityText[getThreadPriority(thread)]}
                        </span>
                        <StatusIndicator status={getThreadStatus(thread)} />
                      </div>
                    </div>
                    <div className="flex gap-2 justify-between md:gap-0">
                      <span className="text-muted-foreground min-w-0 flex-1 text-nowrap font-medium truncate max-w-3xs sm:max-w-lg md:max-w-xl lg:max-w-2xl">
                        <span className="font-medium">
                          {
                            thread?.messages?.[thread?.messages?.length - 1]
                              ?.author?.name
                          }
                          :&nbsp;
                        </span>
                        <span className="truncate">
                          {getFirstTextContent(
                            safeParseJSON(
                              thread?.messages?.[thread?.messages?.length - 1]
                                ?.content ?? ""
                            )
                          )}
                        </span>
                      </span>
                      <div className="text-muted-foreground">
                        {thread?.createdAt
                          ? formatRelativeTime(thread?.createdAt as Date)
                          : null}
                      </div>
                    </div>
                  </CompositeItem>
                );
              })}
            </Composite>
          </div>
        )}
      </CardContent>
    </>
  );
}

export const Route = createFileRoute("/app/_workspace/_main/threads/")({
  component: ThreadsList,
  head: () => {
    return {
      meta: [
        ...seo({
          title: "Threads - FrontDesk",
          description: "Manage your support threads",
        }),
      ],
    };
  },
});
