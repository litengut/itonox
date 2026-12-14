import { expect, test } from "vitest";
import { fullTime, relativeTime } from "@itonox/ui/time";

test("formats timestamps relative to now", () => {
  const now = Date.UTC(2026, 11, 9, 12);
  expect(relativeTime(now - 20_000, now)).toBe("just now");
  expect(relativeTime(now + 20_000, now)).toBe("just now");
  expect(relativeTime(now - 60_000, now)).toBe("1 minute ago");
  expect(relativeTime(now - 5 * 60_000, now)).toBe("5 minutes ago");
  expect(relativeTime(now - 2 * 3_600_000, now)).toBe("2 hours ago");
  expect(relativeTime(now - 3 * 86_400_000, now)).toBe("3 days ago");
});

test("formats the full date and time", () => {
  expect(fullTime(new Date(2026, 11, 9, 14, 5).getTime())).toBe(
    "Dec 9, 2026, 2:05 PM",
  );
});
