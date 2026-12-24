import type { Status } from "@workspace/ui/components/indicator";

export interface DemoLabel {
  name: string;
  color: string;
}

export interface DemoMessage {
  authorName: string;
  content: string;
}

export interface DemoThread {
  id: string;
  shortId: number;
  title: string;
  authorName: string;
  assignedUserName?: string;
  priority: number;
  status: Status;
  labels: DemoLabel[];
  lastMessage: DemoMessage;
  createdAt: Date;
}
