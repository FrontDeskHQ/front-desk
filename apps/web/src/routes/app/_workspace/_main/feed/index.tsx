/** The feed: every loop the reader owns. Start at components/feed/README.md. */

import { useLiveQuery } from "@live-state/sync/client";
import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import {
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { useAtomValue } from "jotai/react";
import { useMemo } from "react";

import { FeedList } from "~/components/feed/feed-list";
import { FeedDataContext, includeFeed } from "~/components/feed/feed-loop";
import type { FeedData } from "~/components/feed/feed-loop";
import { WorkspaceBreadcrumbs } from "~/components/workspace-breadcrumbs";
import { activeOrganizationAtom } from "~/lib/atoms";
import { query } from "~/lib/live-state";

export const Route = createFileRoute("/app/_workspace/_main/feed/")({
  component: FeedPage,
  staticData: {
    breadcrumb: "Feed",
  },
});

function FeedPage() {
  const { user } = getRouteApi("/app").useRouteContext();
  const organizationId = useAtomValue(activeOrganizationAtom)?.id;
  const organization = useLiveQuery(
    query.organization.where({ id: organizationId }).include({
      externalEntities: true,
      organizationUsers: { include: { user: true } },
    })
  )?.[0];
  const loops = useLiveQuery(
    query.loop.where({ organizationId }).include(includeFeed)
  );

  const data = useMemo(
    (): FeedData => ({
      entities: new Map(
        organization?.externalEntities.map((entity) => [
          entity.externalKey,
          entity,
        ])
      ),
      members: new Map(
        organization?.organizationUsers.map(
          ({ enabled, user: { image, name }, userId }) => [
            userId,
            { image, isActive: enabled, name },
          ]
        )
      ),
      userId: user.id,
    }),
    [organization, user.id]
  );

  return (
    <>
      <CardHeader>
        <CardTitle>
          <WorkspaceBreadcrumbs />
        </CardTitle>
      </CardHeader>
      <CardContent className="overflow-y-auto py-10! [scrollbar-gutter:stable]">
        {/* Until the data is here, "all caught up" would be a guess. */}
        {organization && loops && (
          <FeedDataContext value={data}>
            <FeedList loops={loops} userName={user.name} />
          </FeedDataContext>
        )}
      </CardContent>
    </>
  );
}
