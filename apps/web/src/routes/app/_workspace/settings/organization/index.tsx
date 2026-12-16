import { useLiveQuery } from "@live-state/sync/client";
import { useForm, useStore } from "@tanstack/react-form";
import { createFileRoute } from "@tanstack/react-router";
import {
  organizationSettingsSchema,
  safeParseOrgSettings,
} from "@workspace/schemas/organization";
import type { OrganizationSettings } from "@workspace/schemas/organization";
import { Avatar, AvatarUpload } from "@workspace/ui/components/avatar";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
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
  FormControl,
  FormItem,
  FormLabel,
  FormMessage,
} from "@workspace/ui/components/form";
import { Input } from "@workspace/ui/components/input";
import { useAtomValue } from "jotai/react";
import { useMemo } from "react";
import { z } from "zod";

import { activeOrganizationAtom } from "~/lib/atoms";
import { mutate, query } from "~/lib/live-state";
import { uploadFile } from "~/lib/server-funcs/upload-file";
import { seo } from "~/utils/seo";

export const Route = createFileRoute("/app/_workspace/settings/organization/")({
  component: RouteComponent,
  head: () => ({
    meta: [
      ...seo({
        title: "Organization Settings - FrontDesk",
        description: "Manage your organization settings",
      }),
    ],
  }),
});

// TODO: Unify reserved slugs list - extract to shared constant
const reservedSlugs = new Set([
  "support",
  "help",
  "status",
  "api",
  "admin",
  "www",
  "app",
  "dashboard",
  "login",
  "signup",
  "register",
  "account",
  "settings",
  "billing",
  "docs",
  "documentation",
  "blog",
  "about",
  "contact",
  "privacy",
  "terms",
  "legal",
]);

const getTimezoneOffset = (tz: string): { label: string; minutes: number } => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "shortOffset",
    }).formatToParts(new Date());
    const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const normalized = raw === "GMT" ? "GMT+0" : raw;
    const match = normalized.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (!match) return { label: normalized, minutes: 0 };
    const sign = match[1] === "-" ? -1 : 1;
    const hours = Number.parseInt(match[2], 10);
    const mins = match[3] ? Number.parseInt(match[3], 10) : 0;
    return { label: normalized, minutes: sign * (hours * 60 + mins) };
  } catch {
    return { label: "GMT+0", minutes: 0 };
  }
};

const timezoneItems: BaseItem[] = Intl.supportedValuesOf("timeZone")
  .map((tz) => {
    const segments = tz.split("/");
    const region = segments[0];
    const city = (segments.at(-1) ?? "").replaceAll(/_/g, " ");
    const { label: offset, minutes } = getTimezoneOffset(tz);
    return {
      value: tz,
      label: `${city}, ${region} (${offset})`,
      minutes,
    };
  })
  .toSorted((a, b) => a.minutes - b.minutes || a.label.localeCompare(b.label))
  .map(({ value, label }) => ({ value, label }));

const orgProfileSchema = z.object({
  orgName: z.string(),
  orgTimezone: z.string(),
  orgSlug: z
    .string()
    .min(4, "Must be at least 4 characters")
    .regex(/^[a-z-]+$/, {
      message: "Must contain only lowercase letters and dashes",
    })
    .refine((slug) => !reservedSlugs.has(slug.toLowerCase()), {
      message: "This slug is reserved and cannot be used",
    }),
  orgLogo: z.instanceof(File).optional(),
});

function RouteComponent() {
  const currentOrg = useAtomValue(activeOrganizationAtom);
  const org = useLiveQuery(query.organization.first({ id: currentOrg?.id }));
  //TODO: Find a better way to do this since its gonna be used in other places
  const { user } = Route.useRouteContext();
  const isUserOwner =
    useLiveQuery(
      query.organizationUser.first({
        organizationId: currentOrg?.id,
        userId: user.id,
      })
    )?.role === "owner";

  if (!org || !currentOrg) {
    return null;
  }

  return (
    <div className="p-4 flex flex-col gap-8 w-full">
      <OrgProfileForm
        org={org}
        currentOrg={currentOrg}
        isUserOwner={isUserOwner}
      />
    </div>
  );
}

interface OrgFormProps {
  org: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    settings: OrganizationSettings | null;
  };
  currentOrg: { id: string; logoUrl: string | null };
  isUserOwner: boolean;
}

function OrgProfileForm({ org, currentOrg, isUserOwner }: OrgFormProps) {
  const settings = useMemo(
    () => safeParseOrgSettings(org?.settings),
    [org?.settings]
  );

  const { Field, handleSubmit, store } = useForm({
    defaultValues: {
      orgName: org?.name ?? "",
      orgTimezone: settings.timezone,
      orgSlug: org?.slug ?? "",
      orgLogo: undefined,
    } as z.infer<typeof orgProfileSchema>,
    onSubmit: async ({ value }) => {
      if (!currentOrg?.id) return;

      let logoUrl = currentOrg.logoUrl;

      if (value.orgLogo) {
        const formData = new FormData();

        formData.set("file", value.orgLogo);
        formData.set("path", `organizations-logos`);

        logoUrl = await uploadFile({ data: formData });
      }

      const nextSettings = organizationSettingsSchema.parse({
        ...settings,
        timezone: value.orgTimezone,
      });

      mutate.organization.updateSettings({
        organizationId: currentOrg.id,
        name: value.orgName,
        slug: value.orgSlug,
        logoUrl,
        settings: nextSettings,
      });
    },
    validators: {
      onSubmit: orgProfileSchema,
    },
  });

  const nonPersistentIsDirty = useStore(store, (s) =>
    Object.values(s.fieldMeta).some((field) => !field?.isDefaultValue)
  );

  return (
    <form
      className="flex flex-col gap-4 w-full"
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      autoComplete="off"
    >
      <h2 className="text-base">Organization</h2>
      <Card className="bg-[#27272A]/30">
        <CardContent>
          <Field name="orgLogo">
            {(field) => (
              <FormItem field={field} className="flex justify-between">
                <FormLabel>Logo</FormLabel>
                <FormControl>
                  {isUserOwner ? (
                    <AvatarUpload
                      variant="org"
                      size="xl"
                      src={org?.logoUrl}
                      fallback={org?.name || "Unknown Organization"}
                      onFileChange={(file) => field.setValue(file)}
                    />
                  ) : (
                    <Avatar
                      variant="org"
                      size="xl"
                      src={org?.logoUrl}
                      fallback={org?.name || "Unknown Organization"}
                    />
                  )}
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          </Field>
          <Field name="orgName">
            {(field) => (
              <FormItem field={field} className="flex justify-between">
                <FormLabel>Name</FormLabel>
                <FormControl>
                  <Input
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.setValue(e.target.value)}
                    autoComplete="off"
                    className="w-full max-w-3xs"
                    disabled={!isUserOwner}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          </Field>
          <Field name="orgSlug">
            {(field) => (
              <FormItem field={field} className="flex justify-between">
                <FormLabel>Organization slug</FormLabel>
                <FormControl>
                  <Input
                    id={field.name}
                    value={field.state.value}
                    onChange={(e) => field.setValue(e.target.value)}
                    autoComplete="off"
                    className="w-full max-w-3xs"
                    disabled={!isUserOwner}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          </Field>
          <Field name="orgTimezone">
            {(field) => (
              <FormItem field={field} className="flex justify-between">
                <FormLabel>Timezone</FormLabel>
                <FormControl>
                  <Combobox
                    items={timezoneItems}
                    value={field.state.value}
                    onValueChange={(value) => {
                      if (value) {
                        field.setValue(value);
                      }
                    }}
                    disabled={!isUserOwner}
                  >
                    <ComboboxTrigger className="w-full max-w-3xs" />
                    <ComboboxContent>
                      <ComboboxInput placeholder="Search timezone..." />
                      <ComboboxEmpty>No timezone found.</ComboboxEmpty>
                      <ComboboxList>
                        {(item: BaseItem) => (
                          <ComboboxItem key={item.value} value={item.value}>
                            {item.label}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          </Field>
        </CardContent>
      </Card>
      {isUserOwner && (
        <div className="flex justify-end">
          <Button disabled={!nonPersistentIsDirty} type="submit">
            Save
          </Button>
        </div>
      )}
    </form>
  );
}
