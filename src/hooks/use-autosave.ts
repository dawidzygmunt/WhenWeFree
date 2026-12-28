"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface Entry<T> {
  value: T;
  seq: number;
}

/**
 * Debounced saving with one request at a time, so an older save cannot overwrite
 * a newer one. A pending change is sent right away when the page is hidden or
 * closed, and a failed one is kept and retried with the next change.
 *
 * `save` must reject when saving fails.
 */
export function useAutosave<T>(save: (value: T) => Promise<void>, delay = 600) {
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);

  const saveRef = useRef(save);
  const pending = useRef<Entry<T> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(0);
  const seq = useRef(0);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const sendPending = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;

    while (pending.current) {
      const entry = pending.current;
      pending.current = null;
      inFlight.current++;
      setSaving(true);

      let failed = false;
      try {
        await saveRef.current(entry.value);
        setLastSaved(new Date());
      } catch {
        failed = true;
        // Keep it for a retry, unless something newer was scheduled meanwhile
        if (entry.seq === seq.current) pending.current = entry;
      }

      inFlight.current--;
      if (inFlight.current > 0) return;
      setSaving(false);
      // A running timer will send the newer change itself
      if (failed || timer.current) return;
    }
  }, []);

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value, seq: ++seq.current };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        // Otherwise the running request sends it when it finishes
        if (inFlight.current === 0) sendPending();
      }, delay);
    },
    [delay, sendPending]
  );

  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    seq.current++;
  }, []);

  const hasUnsaved = useCallback(
    () => pending.current !== null || inFlight.current > 0,
    []
  );

  useEffect(() => {
    // There may be no later chance to send, so do not wait for a running request
    const onHide = () => {
      if (document.visibilityState === "hidden") sendPending();
    };
    const onPageHide = () => sendPending();

    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      sendPending();
    };
  }, [sendPending]);

  return useMemo(
    () => ({ schedule, discard, hasUnsaved, sendPending, saving, lastSaved }),
    [schedule, discard, hasUnsaved, sendPending, saving, lastSaved]
  );
}
