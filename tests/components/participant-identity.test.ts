import { expect, it, vi } from "vitest";
import {
  forgetParticipant,
  loadParticipant,
  storeParticipant,
} from "@/lib/participant-identity";

const identity = { id: "p1", token: "t1" };

it("stores, loads and forgets a participant per event", () => {
  storeParticipant("e1", identity, "Jan");
  expect(loadParticipant("e1")).toEqual({ identity, name: "Jan" });
  expect(loadParticipant("e2").identity).toBeNull();
  forgetParticipant("e1");
  expect(loadParticipant("e1").identity).toBeNull();
});

it("works when the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  vi.stubGlobal("localStorage", {
    getItem: blocked,
    setItem: blocked,
    removeItem: blocked,
    clear: () => {},
  });
  expect(() => storeParticipant("e1", identity, "Jan")).not.toThrow();
  expect(() => forgetParticipant("e1")).not.toThrow();
  expect(loadParticipant("e1")).toEqual({ identity: null, name: "" });
});
