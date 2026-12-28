import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "@/hooks/use-autosave";

/** A save function whose requests finish when the test says so. */
function controlledSave() {
  const requests: { value: string; finish: () => Promise<void>; fail: () => Promise<void> }[] = [];
  const save = vi.fn(
    (value: string) =>
      new Promise<void>((resolve, reject) => {
        requests.push({
          value,
          finish: () => act(async () => resolve()),
          fail: () => act(async () => reject(new Error("offline"))),
        });
      })
  );
  return { save, requests, sent: () => requests.map((r) => r.value) };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

function setup() {
  const control = controlledSave();
  const hook = renderHook(() => useAutosave(control.save, 600));
  const schedule = (value: string) => act(() => hook.result.current.schedule(value));
  return { ...control, ...hook, schedule };
}

beforeEach(() => {
  vi.useFakeTimers();
});

describe("useAutosave", () => {
  it("sends only the last of several quick changes", async () => {
    const { schedule, sent, requests, result } = setup();
    schedule("a");
    await wait(599);
    schedule("b");
    await wait(599);
    expect(sent()).toEqual([]);
    await wait(1);
    expect(sent()).toEqual(["b"]);
    expect(result.current.saving).toBe(true);
    expect(result.current.hasUnsaved()).toBe(true);

    await requests[0].finish();
    expect(result.current.saving).toBe(false);
    expect(result.current.lastSaved).toBeInstanceOf(Date);
    expect(result.current.hasUnsaved()).toBe(false);
  });

  it("waits for a running save, then sends the newest change", async () => {
    const { schedule, sent, requests } = setup();
    schedule("a");
    await wait(600);
    schedule("b");
    await wait(600);
    schedule("c");
    await wait(600);
    expect(sent()).toEqual(["a"]);
    await requests[0].finish();
    expect(sent()).toEqual(["a", "c"]);
  });

  it("does not cut the delay of a newer change short", async () => {
    const { schedule, sent, requests } = setup();
    schedule("a");
    await wait(600);
    schedule("b");
    await requests[0].finish();
    expect(sent()).toEqual(["a"]);
    await wait(600);
    expect(sent()).toEqual(["a", "b"]);
  });

  it("keeps a failed change and sends it when asked", async () => {
    const { schedule, sent, requests, result } = setup();
    schedule("a");
    await wait(600);
    await requests[0].fail();
    expect(result.current).toMatchObject({ saving: false, lastSaved: null });
    expect(result.current.hasUnsaved()).toBe(true);
    await wait(5000);
    expect(sent()).toEqual(["a"]);

    act(() => void result.current.sendPending());
    expect(sent()).toEqual(["a", "a"]);
  });

  it("does not bring a failed change back over a newer one", async () => {
    const { schedule, sent, requests, result } = setup();
    schedule("old");
    await wait(600);
    schedule("new");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(sent()).toEqual(["old", "new"]);
    await requests[1].finish();
    await requests[0].fail();
    expect(result.current.hasUnsaved()).toBe(false);
  });

  it("sends immediately when the page is hidden, but not when shown", async () => {
    const { schedule, sent } = setup();
    schedule("a");
    act(() => setVisibility("visible"));
    expect(sent()).toEqual([]);
    act(() => setVisibility("hidden"));
    expect(sent()).toEqual(["a"]);
    await wait(600);
    expect(sent()).toEqual(["a"]);
  });

  it("sends immediately when the component goes away", () => {
    const { schedule, sent, unmount } = setup();
    schedule("a");
    unmount();
    expect(sent()).toEqual(["a"]);
  });

  it("sends nothing after discard", async () => {
    const { schedule, sent, result, unmount } = setup();
    schedule("a");
    act(() => result.current.discard());
    await wait(600);
    unmount();
    expect(sent()).toEqual([]);
  });

  it("discard also drops a running save that fails later", async () => {
    const { schedule, requests, result } = setup();
    schedule("a");
    await wait(600);
    act(() => result.current.discard());
    await requests[0].fail();
    expect(result.current.hasUnsaved()).toBe(false);
  });
});
