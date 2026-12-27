import { cn } from "@workspace/ui/lib/utils";

export const PriorityIndicator = ({ priority }: { priority: number }) => (
  <div
    className={cn(
      "h-[11px] w-[14px] flex justify-between items-center",
      priority > 0 && "items-end"
    )}
    title={priorityText[priority]}
  >
    <div
      className={cn(
        "w-[3px] h-3/5 rounded-full bg-primary/50",
        priority >= 1 && "bg-primary",
        priority === 4 && "bg-destructive",
        priority === 0 && "h-1"
      )}
    />
    <div
      className={cn(
        "w-[3px] h-4/5 rounded-full bg-primary/50",
        priority >= 2 && "bg-primary",
        priority === 4 && "bg-destructive",
        priority === 0 && "h-1"
      )}
    />
    <div
      className={cn(
        "w-[3px] h-full rounded-full bg-primary/50",
        priority >= 3 && "bg-primary",
        priority === 4 && "bg-destructive",
        priority === 0 && "h-1"
      )}
    />
  </div>
);

export const priorityText: Record<number, string> = {
  0: "No priority",
  1: "Low",
  2: "Medium",
  3: "High",
  4: "Urgent",
};

export const PriorityText = ({ priority }: { priority: number }) =>
  priorityText[priority];

export type Status = "open" | "closed";

export const statusText: Record<Status, string> = {
  closed: "Closed",
  open: "Open",
};

export const StatusText = ({ status }: { status: Status }) =>
  statusText[status];

export const StatusIndicator = ({
  status,
  className,
}: {
  status: Status;
  className?: string;
}) => (
  <svg
    width="32"
    height="32"
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={cn(
      "size-3.5",
      status === "open"
        ? "stroke-4 text-foreground-secondary"
        : "dark:text-green-700 text-green-600",
      className
    )}
  >
    <title>{statusText[status]}</title>
    {status === "open" ? (
      <circle
        cx={16}
        cy={16}
        r={14}
        stroke="currentColor"
        strokeDasharray="4 10"
        strokeLinecap="round"
      />
    ) : (
      <path
        d="M16 1C24.2843 1 31 7.71573 31 16C31 24.2843 24.2843 31 16 31C7.71573 31 1 24.2843 1 16C1 7.71573 7.71573 1 16 1ZM24.6074 10.9443C24.1943 10.3915 23.4114 10.2775 22.8584 10.6904L12.8496 18.165L10.0068 14.3604C9.59379 13.8073 8.81092 13.6935 8.25781 14.1064C7.70478 14.5196 7.59084 15.3034 8.00391 15.8564L11.5938 20.6631C12.0068 21.2162 12.7916 21.3291 13.3447 20.916L24.3545 12.6934C24.9074 12.2802 25.0204 11.4974 24.6074 10.9443Z"
        fill="currentColor"
      />
    )}
  </svg>
);
