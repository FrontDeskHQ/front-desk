import {
  addDays,
  differenceInCalendarDays,
  format,
  nextMonday,
  setHours,
  startOfDay,
} from "date-fns";

const MORNING = 9;

/** Finishes a sentence: "locked out since this morning". */
export const sinceWords = (at: Date, now = new Date()): string => {
  const days = differenceInCalendarDays(now, at);
  if (days <= 0) {
    const hour = at.getHours();
    if (now.getTime() - at.getTime() < 60 * 60_000) {
      return "since a few minutes ago";
    }
    if (hour < 5) {
      return "since last night";
    }
    if (hour < 12) {
      return "since this morning";
    }
    return hour < 18 ? "since this afternoon" : "since this evening";
  }
  if (days === 1) {
    return "since yesterday";
  }
  return `since ${format(at, days < 7 ? "EEEE" : "MMM d")}`;
};

/** "tomorrow at 9:00 AM" */
export const untilWords = (until: Date | string, now = new Date()): string => {
  const at = new Date(until);
  const days = differenceInCalendarDays(at, now);
  const time = format(at, "h:mm a");
  if (days === 0) {
    return `today at ${time}`;
  }
  if (days === 1) {
    return `tomorrow at ${time}`;
  }
  return `${format(at, days > 0 && days < 7 ? "EEEE" : "MMM d")} at ${time}`;
};

export const ago = (at: Date, now = new Date()): string => {
  const minutes = Math.max(
    1,
    Math.round((now.getTime() - at.getTime()) / 60_000)
  );
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
};

export const snoozeOptions = (
  now = new Date()
): { label: string; until: Date }[] => {
  const morningOf = (day: Date) => setHours(startOfDay(day), MORNING);
  return [
    { label: "Tomorrow at 9am", until: morningOf(addDays(now, 1)) },
    { label: "In 3 days", until: morningOf(addDays(now, 3)) },
    { label: "Next Monday", until: morningOf(nextMonday(now)) },
  ];
};
