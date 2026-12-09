import { render, screen } from "@testing-library/react";
import { History } from "lucide-react";
import { afterEach, expect, test, vi } from "vitest";
import { relativeTime, TimeBadge } from "./noteTimes";
import { loadLastOpened, saveLastOpened } from "./timeTags";

afterEach(() => vi.unstubAllGlobals());

test("formats timestamps relative to now", () => {
  const now = Date.UTC(2026, 11, 9, 12);
  expect(relativeTime(now - 20_000, now)).toBe("just now");
  expect(relativeTime(now - 5 * 60_000, now)).toBe("5 minutes ago");
  expect(relativeTime(now - 3 * 86_400_000, now)).toBe("3 days ago");
});

test("keeps last-opened timestamps per note and ignores bad data", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  expect(loadLastOpened()).toEqual({});
  saveLastOpened({ a: 1765281600000 });
  expect(loadLastOpened()).toEqual({ a: 1765281600000 });
  storage.set("itonox-last-opened", '{"a":5,"b":"x","c":null}');
  expect(loadLastOpened()).toEqual({ a: 5 });
  storage.set("itonox-last-opened", "not json");
  expect(loadLastOpened()).toEqual({});
});

test("a time badge shows relative time with the full date on hover", () => {
  const value = Date.now() - 2 * 3_600_000;
  render(<TimeBadge label="Modified" icon={History} value={value} />);
  const time = screen.getByText("2 hours ago");
  expect(time.tagName).toBe("TIME");
  expect(time).toHaveAttribute("datetime", new Date(value).toISOString());
  expect(time.parentElement).toHaveTextContent("Modified 2 hours ago");
  expect(time.parentElement?.getAttribute("title")).toMatch(/^Modified /);
});
