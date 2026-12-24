import type { Status } from "@workspace/ui/components/indicator";

export interface MockAuthor {
  name: string;
}

export interface MockMessage {
  id: string;
  author: MockAuthor;
  content: string;
  createdAt: Date;
}

export interface MockLabel {
  name: string;
  color: string;
}

export interface MockThreadState {
  title: string;
  shortId: number;
  status: Status;
  priority: number;
  assignedUserName: string | null;
  labels: MockLabel[];
}
