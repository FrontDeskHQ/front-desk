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
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@workspace/ui/components/sidebar";
import {
  TreeJoin,
  TreeSkip,
  treeRowClassName,
} from "@workspace/ui/components/tree";
import { cn } from "@workspace/ui/lib/utils";
import { Activity, Inbox, MessagesSquare, Search } from "lucide-react";

import { FirstStepsChecklist } from "~/components/onboarding/first-steps-checklist";

import { OrgSwitcher } from "./organization-switcher";
import { Widget } from "./widget";

const TREE_GAP_PX = 2;

interface Item {
  title: string;
  url: string;
  route: string;
  icon?: React.ComponentType<Record<string, never>>;
  items?: Item[];
  collapsible?: boolean;
}

const items: Item[] = [
  {
    icon: Inbox,
    route: "/app/_workspace/_main/feed/",
    title: "Feed",
    url: "/app/feed/",
  },
  {
    icon: Activity,
    route: "/app/_workspace/_main/signal/",
    title: "Signals",
    url: "/app/signal/",
  },
  {
    icon: MessagesSquare,
    items: [
      {
        title: "Open",
        url: "/app/threads/open",
        route: "/app/_workspace/_main/threads/open",
      },
      {
        title: "Assigned to me",
        url: "/app/threads/assigned",
        route: "/app/_workspace/_main/threads/assigned",
      },
    ],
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
                <SidebarMenuItem
                  key={item.title}
                  className="flex flex-col gap-0.5"
                >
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
                  {item.items && item.items.length > 0 && (
                    <SidebarMenuSub className="ml-0 translate-x-0 gap-0.5 border-l-0 py-0 pl-2">
                      {item.items.map((subItem, index, subItems) => {
                        const isLast = index === subItems.length - 1;

                        return (
                          <SidebarMenuSubItem
                            key={subItem.title}
                            className={cn(treeRowClassName, "min-h-7")}
                          >
                            {isLast ? (
                              <TreeJoin isLast stretchStart={TREE_GAP_PX} />
                            ) : (
                              <TreeSkip
                                stretchStart={TREE_GAP_PX}
                                stretchEnd={TREE_GAP_PX}
                              />
                            )}
                            <SidebarMenuSubButton
                              asChild
                              className="min-w-0 flex-1 translate-x-0"
                              isActive={matches.some(
                                (match) => match.routeId === subItem.route
                              )}
                            >
                              <Link to={subItem.url}>
                                {subItem.icon && <subItem.icon />}
                                <span>{subItem.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        );
                      })}
                    </SidebarMenuSub>
                  )}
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
