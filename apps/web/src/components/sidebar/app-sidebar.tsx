import { useFlag } from "@reflag/react-sdk";
import { Link, useMatches } from "@tanstack/react-router";
import { ActionButton } from "@workspace/ui/components/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@workspace/ui/components/sidebar";
import { Activity, MessagesSquare, Search } from "lucide-react";

import { FirstStepsChecklist } from "~/components/onboarding/first-steps-checklist";

import { OrgSwitcher } from "./organization-switcher";
import { Widget } from "./widget";

interface Item {
  title: string;
  url: string;
  route: string;
  icon?: React.ComponentType<Record<string, never>>;
}

const items: Item[] = [
  {
    icon: Activity,
    route: "/app/_workspace/_main/signal/",
    title: "Signals",
    url: "/app/signal/",
  },
  {
    icon: MessagesSquare,
    route: "/app/_workspace/_main/threads/",
    title: "Threads",
    url: "/app/threads/",
  },
];

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const matches = useMatches();

  const { isEnabled: isSearchEnabled } = useFlag("in-app-search");

  return (
    <Sidebar {...props}>
      <SidebarHeader className="bg-none flex-row">
        <OrgSwitcher />
        {isSearchEnabled && (
          <ActionButton
            variant="ghost"
            size="icon"
            tooltip="Search"
            render={<Link to="/app/search" />}
          >
            <Search />
          </ActionButton>
        )}
        {/* <NavMain items={data.navMain} /> */}
      </SidebarHeader>
      <SidebarContent className="bg-none">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {items.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={matches.some(
                      (match) => match.routeId === item.route
                    )}
                  >
                    <Link to={item.url}>
                      {item.icon && <item.icon />}
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {/* <NavFavorites favorites={data.favorites} /> */}
        {/* <NavWorkspaces workspaces={data.workspaces} /> */}
        {/* <NavSecondary items={data.navSecondary} className="mt-auto" /> */}
      </SidebarContent>
      <SidebarFooter>
        <FirstStepsChecklist>
          <Widget />
        </FirstStepsChecklist>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
