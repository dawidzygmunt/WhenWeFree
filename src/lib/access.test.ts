import { expect, it } from "vitest";
import { createEditToken, verifyEditToken } from "@/lib/edit-token";
import {
  buildEditLink,
  parseEditHash,
  parseStoredParticipant,
} from "@/lib/participant-identity";
import { isRateLimited } from "@/lib/rate-limit";

it("verifies only the matching edit token", () => {
  const { token, hash } = createEditToken();
  expect(verifyEditToken(token, hash)).toBe(true);
  expect(verifyEditToken(createEditToken().token, hash)).toBe(false);
  expect(verifyEditToken(token, null)).toBe(false);
});

it("round-trips the edit link", () => {
  const identity = { id: "cabc123", token: createEditToken().token };
  const link = new URL(buildEditLink("https://example.com/event/x", identity));
  expect(parseEditHash(link.hash)).toEqual(identity);
  expect(parseEditHash("#other")).toBeNull();
});

it("survives damaged and old-format stored data", () => {
  const empty = { identity: null, name: "" };
  expect(parseStoredParticipant("{zle")).toEqual(empty);
  expect(parseStoredParticipant("null")).toEqual(empty);
  expect(parseStoredParticipant('{"id":"a","name":"Jan","slots":[]}')).toEqual({
    identity: null,
    name: "Jan",
  });
});

it("limits requests within a one-minute window", () => {
  const hit = (now: number) => isRateLimited("test", 2, now);
  expect([hit(0), hit(1), hit(2), hit(60_000)]).toEqual([false, false, true, false]);
});
