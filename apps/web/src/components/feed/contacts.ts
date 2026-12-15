/**
 * Contacts: where a draft goes. Mocked, like the rest of the feed.
 *
 * A contact is one person on one channel: Priya in her support thread on
 * Slack, Priya by email, Ana in a Slack DM, Ana on PR #874. Who and where
 * are picked together (2026-12-15): a channel alone means nothing without
 * the person, and in a Slack or Discord thread the thread decides both.
 */

import type { FeedLoop } from "./mock-loops";
import { MOCK_TEAMMATES } from "./mock-loops";

export type Provider = "slack" | "discord" | "email";

export type Channel =
  /** The customer's support thread, wherever it lives. */
  | { kind: "thread"; provider: Provider; shortId: number; place: string }
  | { kind: "slack_dm" }
  | { kind: "slack_channel"; name: string }
  | { kind: "email"; address: string }
  /** A comment on the PR or issue the loop waits on. */
  | { kind: "github"; ref: string }
  | { kind: "linear"; ref: string };

export interface Contact {
  id: string;
  /** Full name; matches `ThreadRef.customer.name` or `MOCK_TEAMMATES[*].name`. */
  person: string;
  role: "customer" | "teammate";
  channel: Channel;
}

export type ChannelIcon = Provider | "github" | "linear";

/** How a channel reads in the UI: `short` on the pill, `detail` in menus. */
export function describeChannel(channel: Channel): {
  icon: ChannelIcon;
  short: string;
  detail: string;
} {
  switch (channel.kind) {
    case "thread": {
      return {
        detail: `Reply in #${channel.shortId} · ${channel.place}`,
        icon: channel.provider,
        short: `#${channel.shortId} on ${PROVIDER_NAME[channel.provider]}`,
      };
    }
    case "slack_dm": {
      return { detail: "Direct message on Slack", icon: "slack", short: "Slack DM" };
    }
    case "slack_channel": {
      return {
        detail: `Post in ${channel.name} on Slack`,
        icon: "slack",
        short: channel.name,
      };
    }
    case "email": {
      return { detail: `New email to ${channel.address}`, icon: "email", short: "Email" };
    }
    case "github": {
      return {
        detail: `Comment on ${channel.ref} on GitHub`,
        icon: "github",
        short: channel.ref,
      };
    }
    default: {
      return {
        detail: `Comment on ${channel.ref} in Linear`,
        icon: "linear",
        short: channel.ref,
      };
    }
  }
}

const PROVIDER_NAME: Record<Provider, string> = {
  discord: "Discord",
  email: "email",
  slack: "Slack",
};

function thread(
  person: string,
  shortId: number,
  provider: Provider,
  place: string
): Contact {
  return {
    channel: { kind: "thread", place, provider, shortId },
    id: `${person}:#${shortId}`,
    person,
    role: "customer",
  };
}

function customer(person: string, channel: Channel, key: string): Contact {
  return { channel, id: `${person}:${key}`, person, role: "customer" };
}

function teammate(first: keyof typeof MOCK_TEAMMATES, channel: Channel, key: string): Contact {
  const person = MOCK_TEAMMATES[first]?.name ?? first;
  return { channel, id: `${person}:${key}`, person, role: "teammate" };
}

const DM: Channel = { kind: "slack_dm" };
const ENG: Channel = { kind: "slack_channel", name: "#eng-support" };

export const MOCK_CONTACTS: Contact[] = [
  thread("Lena Ortiz", 1832, "slack", "#acme-support on Slack"),
  customer("Lena Ortiz", { address: "lena@acme.com", kind: "email" }, "email"),
  thread("Sam Patel", 1838, "email", "sam@northwind.io"),
  thread("Ivy Chen", 1841, "discord", "#help on Discord"),
  customer("Ivy Chen", { address: "ivy@globex.com", kind: "email" }, "email"),
  thread("Priya Nair", 1851, "slack", "#lumen-support on Slack"),
  customer("Priya Nair", { address: "priya@lumenhealth.com", kind: "email" }, "email"),
  thread("Kai Moreno", 1777, "slack", "#mosaic-support on Slack"),
  thread("June Park", 1821, "discord", "#bugs on Discord"),
  thread("Noor Haddad", 1790, "email", "noor@halcyon.dev"),
  thread("Tom Becker", 1849, "email", "tom@brightline.co"),
  thread("Ola Brandt", 1812, "slack", "#pinecrest-support on Slack"),
  thread("Wen Zhao", 1853, "discord", "#api-help on Discord"),
  customer("Wen Zhao", { address: "wen@kitebase.io", kind: "email" }, "email"),
  thread("Rafa Lima", 1760, "email", "rafa@orbital.app"),
  thread("Dana Kim", 1701, "slack", "#fieldnote-support on Slack"),
  teammate("Ana", DM, "dm"),
  teammate("Ana", { kind: "github", ref: "PR #874" }, "pr-874"),
  teammate("Ana", ENG, "eng"),
  teammate("Maya", DM, "dm"),
  teammate("Maya", { kind: "linear", ref: "ENG-377" }, "eng-377"),
  teammate("Maya", ENG, "eng"),
  teammate("Jordan", DM, "dm"),
  teammate("Jordan", { kind: "linear", ref: "ENG-398" }, "eng-398"),
  teammate("Jordan", ENG, "eng"),
];

export function contactById(id: string): Contact | undefined {
  return MOCK_CONTACTS.find((c) => c.id === id);
}

/** A thread's own contact: replying in place. */
export function threadContact(shortId: number): Contact | undefined {
  return MOCK_CONTACTS.find(
    (c) => c.channel.kind === "thread" && c.channel.shortId === shortId
  );
}

/**
 * Where the draft goes before you change anything: what the Agent picked,
 * or, with no draft, a reply in each of your threads.
 */
export function defaultRecipients(loop: FeedLoop): Contact[] {
  const ids =
    loop.ready.kind === "draft"
      ? loop.ready.to
      : loop.threads.map((t) => `${t.customer.name}:#${t.shortId}`);
  return ids.flatMap((id) => contactById(id) ?? []);
}

/**
 * Everyone you could send this draft to, current person first: the people
 * on the loop's threads, then teammates. Grouped by person, every channel.
 */
export function contactOptions(
  loop: FeedLoop,
  current: Contact
): { person: string; contacts: Contact[] }[] {
  const people = [
    current.person,
    ...(current.role === "teammate"
      ? Object.values(MOCK_TEAMMATES).map((t) => t.name)
      : loop.threads.map((t) => t.customer.name)),
    ...(current.role === "teammate"
      ? loop.threads.map((t) => t.customer.name)
      : Object.values(MOCK_TEAMMATES).map((t) => t.name)),
  ];
  return [...new Set(people)].map((person) => ({
    contacts: MOCK_CONTACTS.filter((c) => c.person === person),
    person,
  }));
}

export function firstName(person: string) {
  return person.split(" ")[0] ?? person;
}
