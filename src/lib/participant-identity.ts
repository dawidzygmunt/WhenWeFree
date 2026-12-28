/** Proof that this browser may edit a participant's availability. */
export interface ParticipantIdentity {
  id: string;
  token: string;
}

interface StoredParticipant {
  identity: ParticipantIdentity | null;
  name: string;
}

const storageKey = (eventId: string) => `participant_${eventId}`;

const EDIT_HASH = /^#edit=([^.]+)\.(.+)$/;

/** Parse a stored entry; damaged data or entries without a token give no identity. */
export function parseStoredParticipant(raw: string | null): StoredParticipant {
  const empty = { identity: null, name: "" };
  if (!raw) return empty;
  try {
    const { id, token, name } = JSON.parse(raw) ?? {};
    return {
      identity:
        typeof id === "string" && typeof token === "string" ? { id, token } : null,
      name: typeof name === "string" ? name : "",
    };
  } catch {
    return empty;
  }
}

export function loadParticipant(eventId: string): StoredParticipant {
  try {
    return parseStoredParticipant(localStorage.getItem(storageKey(eventId)));
  } catch {
    // Storage can be blocked by the browser
    return { identity: null, name: "" };
  }
}

export function storeParticipant(
  eventId: string,
  identity: ParticipantIdentity,
  name: string
) {
  try {
    localStorage.setItem(storageKey(eventId), JSON.stringify({ ...identity, name }));
  } catch {
    // Without storage the edit link still works
  }
}

export function forgetParticipant(eventId: string) {
  try {
    localStorage.removeItem(storageKey(eventId));
  } catch {
    // Nothing was stored
  }
}

// The token travels in the fragment, which browsers do not send to servers.
export function buildEditLink(eventUrl: string, { id, token }: ParticipantIdentity) {
  return `${eventUrl}#edit=${id}.${token}`;
}

export function parseEditHash(hash: string): ParticipantIdentity | null {
  const match = EDIT_HASH.exec(hash);
  return match ? { id: match[1], token: match[2] } : null;
}
