import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createRoot } from "solid-js";
import { createCardLoader } from "./cardLoader";

type Entry = { target: Element; isIntersecting: boolean };
let observers: FakeObserver[] = [];
class FakeObserver {
  observed = new Set<Element>();
  disconnected = false;
  constructor(
    readonly callback: (entries: Entry[]) => void,
    readonly options: IntersectionObserverInit,
  ) {
    observers.push(this);
  }
  observe(element: Element) {
    this.observed.add(element);
  }
  unobserve(element: Element) {
    this.observed.delete(element);
  }
  disconnect() {
    this.disconnected = true;
  }
  see(element: Element, isIntersecting = true) {
    this.callback([{ target: element, isIntersecting }]);
  }
}

let idleCallbacks: ((deadline: IdleDeadline) => void)[] = [];
const idleFor = (remaining: () => number) =>
  ({ didTimeout: false, timeRemaining: remaining }) as IdleDeadline;

beforeEach(() => {
  observers = [];
  idleCallbacks = [];
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  window.requestIdleCallback = ((callback: (deadline: IdleDeadline) => void) => {
    idleCallbacks.push(callback);
    return idleCallbacks.length;
  }) as typeof window.requestIdleCallback;
  window.cancelIdleCallback = (() => {}) as typeof window.cancelIdleCallback;
});
afterEach(() => vi.unstubAllGlobals());

const cards = (count: number) =>
  Array.from({ length: count }, () => document.createElement("article"));

test("a card mounts when it nears the viewport, once", () => {
  createRoot((dispose) => {
    const root = document.createElement("section");
    const loader = createCardLoader(() => root);
    const [a, b] = cards(2);
    const mountA = vi.fn();
    const mountB = vi.fn();
    loader.watch(a!, mountA);
    loader.watch(b!, mountB);
    const [observer] = observers;
    expect(observers).toHaveLength(1);
    expect(observer!.options.root).toBe(root);
    observer!.see(b!, false);
    expect(mountB).not.toHaveBeenCalled();
    observer!.see(b!);
    observer!.see(b!);
    expect(mountB).toHaveBeenCalledTimes(1);
    expect(mountA).not.toHaveBeenCalled();
    expect(observer!.observed.has(b!)).toBe(false);
    expect(observer!.observed.has(a!)).toBe(true);
    dispose();
  });
});

test("idle time mounts the waiting cards in order, within its budget", () => {
  createRoot((dispose) => {
    const loader = createCardLoader(() => undefined);
    const elements = cards(5);
    const order: number[] = [];
    elements.forEach((element, i) => loader.watch(element, () => order.push(i)));
    expect(idleCallbacks).toHaveLength(1);
    // Plenty of time for two cards, then the deadline runs out.
    let left = 20;
    idleCallbacks.shift()!(idleFor(() => (left -= 10)));
    expect(order).toEqual([0, 1]);
    // The rest wait for the next idle period.
    expect(idleCallbacks).toHaveLength(1);
    idleCallbacks.shift()!(idleFor(() => 50));
    expect(order).toEqual([0, 1, 2, 3, 4]);
    expect(idleCallbacks).toHaveLength(0);
    dispose();
  });
});

test("a card that left is not mounted, and disposing stops the observer", () => {
  createRoot((dispose) => {
    const loader = createCardLoader(() => undefined);
    const [a, b] = cards(2);
    const mountA = vi.fn();
    const mountB = vi.fn();
    loader.watch(a!, mountA);
    loader.watch(b!, mountB);
    loader.unwatch(a!);
    idleCallbacks.shift()!(idleFor(() => 50));
    expect(mountA).not.toHaveBeenCalled();
    expect(mountB).toHaveBeenCalledTimes(1);
    dispose();
    expect(observers[0]!.disconnected).toBe(true);
  });
});

test("without IntersectionObserver every card mounts at once", () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  createRoot((dispose) => {
    const loader = createCardLoader(() => undefined);
    const mount = vi.fn();
    loader.watch(document.createElement("article"), mount);
    expect(mount).toHaveBeenCalledTimes(1);
    dispose();
  });
});
