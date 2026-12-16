import type { InferLiveObject } from "@live-state/sync";
import { ReflagClientProvider } from "@reflag/react-sdk";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { SidebarProvider } from "@workspace/ui/components/sidebar";
import type { schema } from "api/schema";
import { useAtomValue } from "jotai/react";
import { usePostHog } from "posthog-js/react";
import { lazy, Suspense, useEffect } from "react";

import { workspaceNavHandle } from "~/components/sidebar/workspace-nav";
import { activeOrganizationAtom } from "~/lib/atoms";
import { hasDeveloperToolAccess } from "~/lib/developer-tools/access";
import { reflagClient } from "~/lib/feature-flag";
import { useOrganizationSwitcher } from "~/lib/hooks/query/use-organization-switcher";
import { fetchClient } from "~/lib/live-state";

const LazyToolbar = lazy(() =>
  import("~/components/devtools/toolbar").then(({ Toolbar }) => ({
    default: Toolbar,
  }))
);

export type WindowWithCachedOrgUsers = Window & {
  cachedOrgUsers?: {
    organizationUsers: InferLiveObject<
      (typeof schema)["organizationUser"],
      { organization: true }
    >[];
  };
};
export const Route = createFileRoute("/app/_workspace")({
  beforeLoad: async ({ context: _context }) => {
    let orgUsers =
      typeof window === "undefined"
        ? undefined
        : (window as WindowWithCachedOrgUsers).cachedOrgUsers;

    if (orgUsers) {
      return orgUsers;
    }

    orgUsers = {
      organizationUsers: await fetchClient.query.organizationUser
        .forUser({})
        .catch(() => []),
    };

    if (
      !orgUsers.organizationUsers ||
      orgUsers.organizationUsers.length === 0
    ) {
      throw redirect({
        to: "/app/onboarding",
      });
    }

    if (typeof window !== "undefined") {
      (window as WindowWithCachedOrgUsers).cachedOrgUsers = orgUsers;
    }

    return orgUsers;
  },
  component: RouteComponent,
});

function RouteComponent() {
  // This is needed to set the active organization in the organization switcher
  useOrganizationSwitcher();

  const { user, organizationUsers } = Route.useRouteContext();

  const posthog = usePostHog();

  const currentOrg = useAtomValue(activeOrganizationAtom);
  const showDeveloperToolbar = hasDeveloperToolAccess({
    isDevelopment: import.meta.env.DEV,
    organizationId: currentOrg?.id,
    organizationUsers,
    user,
  });

  useEffect(() => {
    if (user?.id) {
      posthog?.identify(user.id, {
        name: user.name,
      });
    }
  }, [user?.id, user?.name, posthog]);

  useEffect(() => {
    if (currentOrg?.id) {
      posthog?.group("organization", currentOrg.id, {
        name: currentOrg.name,
      });
    }
  }, [currentOrg?.id, currentOrg?.name, posthog]);

  useEffect(() => {
    reflagClient.initialize();
  }, []);

  return (
    <div className="flex flex-col w-full overflow-hidden h-svh">
      <ReflagClientProvider client={reflagClient}>
        <SidebarProvider
          handle={workspaceNavHandle}
          className="min-h-0 overflow-hidden"
        >
          <Outlet />
        </SidebarProvider>
        {showDeveloperToolbar && (
          <Suspense fallback={null}>
            <LazyToolbar />
          </Suspense>
        )}
      </ReflagClientProvider>
    </div>
  );
}
