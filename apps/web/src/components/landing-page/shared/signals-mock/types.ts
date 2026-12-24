export type MockActionKind =
  | "apply_label"
  | "create_issue"
  | "link_issue"
  | "link_pr"
  | "mark_duplicate"
  | "reply"
  | "set_status";

export interface MockThreadReference {
  author?: { name: string; user?: { image?: string | null } };
  assignedUser?: { name: string } | null;
  assignedUserId?: string | null;
  createdAt?: Date;
  id: string;
  name: string;
  priority?: number;
  shortId: number;
}

export interface MockSignalCardData {
  alternativeKinds?: MockActionKind[];
  authorName: string;
  /**
   * Pre-rendered relative label ("4m"), not a `Date`. Formatting a real date
   * against `new Date()` renders differently on the server than at hydration;
   * the mock only ever needs the frozen copy anyway.
   */
  createdAtLabel: string;
  id: string;
  primaryKinds: MockActionKind[];
  recommendation: string;
  shortId: number;
  summary: string;
  title: string;
}
