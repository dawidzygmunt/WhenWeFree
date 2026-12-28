"use client";

import { useEffect, useState, useCallback, use, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { TimeGrid } from "@/components/availability/time-grid";
import { AvailabilityLegend } from "@/components/availability/availability-legend";
import { ParticipantList } from "@/components/availability/participant-list";
import {
  Calendar,
  Clock,
  Loader2,
  Users,
  CheckCircle,
  ArrowLeft,
  Link as LinkIcon,
} from "lucide-react";
import { format, parseISO } from "date-fns";
import { pl } from "date-fns/locale";
import { getAllSlots, getParticipantSlots } from "@/lib/availability";
import {
  buildEditLink,
  forgetParticipant,
  loadParticipant,
  parseEditHash,
  storeParticipant,
  type ParticipantIdentity,
} from "@/lib/participant-identity";
import { formatTimeForDisplay } from "@/lib/time-utils";
import { toast } from "sonner";
import { useAutosave } from "@/hooks/use-autosave";
import { useIsMobile } from "@/hooks/use-is-mobile";
import type { EventResponse, TimeSlot } from "@/types";

// Browsers allow 64 KB of keepalive bodies in total, so leave room for two saves
const MAX_KEEPALIVE_LENGTH = 30_000;

interface AvailabilityChange {
  identity: ParticipantIdentity;
  slots: TimeSlot[];
}

async function fetchEvent(slug: string): Promise<EventResponse> {
  const response = await fetch(`/api/events/${slug}`);
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? "Wydarzenie nie zostało znalezione"
        : "Wystąpił błąd podczas pobierania wydarzenia"
    );
  }
  return response.json();
}

export default function EventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  const [loading, setLoading] = useState(true);
  const [eventData, setEventData] = useState<EventResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const eventId = eventData?.event.id;

  // Participant state
  const [participantName, setParticipantName] = useState("");
  const [identity, setIdentity] = useState<ParticipantIdentity | null>(null);
  const participantId = identity?.id;
  const [joiningEvent, setJoiningEvent] = useState(false);

  // Availability state
  const [selectedSlots, setSelectedSlots] = useState<TimeSlot[]>([]);
  // Counts local edits, to detect the ones made while a refresh was running
  const editCount = useRef(0);

  // View mode
  const [viewMode, setViewMode] = useState<"edit" | "view">("edit");

  // Mobile detection
  const isMobile = useIsMobile();

  // Load the event and recognise a returning participant
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const data = await fetchEvent(slug);
        if (cancelled) return;

        const { event, participants, availability } = data;
        const stored = loadParticipant(event.id);
        const linked = parseEditHash(window.location.hash);
        const known = [linked, stored.identity]
          .filter((candidate) => candidate !== null)
          .map((candidate) => ({
            identity: candidate,
            participant: participants.find((p) => p.id === candidate.id),
          }))
          .find(({ participant }) => participant);

        if (linked) {
          // Keep the secret out of the address bar, so it is not shared by accident
          window.history.replaceState(
            window.history.state,
            "",
            window.location.pathname + window.location.search
          );
        }

        if (known?.participant) {
          const { name } = known.participant;
          storeParticipant(event.id, known.identity, name);
          setIdentity(known.identity);
          setParticipantName(name);
          setSelectedSlots(
            getParticipantSlots(event, availability, known.identity.id)
          );
        } else {
          setParticipantName(stored.name);
        }
        setEventData(data);
      } catch (err) {
        if (cancelled) return;
        console.error("Error fetching event:", err);
        setError(
          err instanceof Error
            ? err.message
            : "Wystąpił błąd podczas pobierania wydarzenia"
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const saveAvailability = useCallback(
    async ({ identity, slots }: AvailabilityChange) => {
      const body = JSON.stringify({
        participantId: identity.id,
        token: identity.token,
        slots,
      });

      try {
        const response = await fetch(`/api/events/${slug}/availability`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          // Lets the request finish after the page is closed
          keepalive: body.length <= MAX_KEEPALIVE_LENGTH,
        });

        if (response.status === 403 && eventId) {
          forgetParticipant(eventId);
          setIdentity(null);
          setSelectedSlots([]);
        }
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || "Nie udało się zapisać zmian");
        }
      } catch (err) {
        console.error("Error saving availability:", err);
        toast.error(
          err instanceof Error && !(err instanceof TypeError)
            ? err.message
            : "Nie udało się zapisać zmian. Sprawdź połączenie."
        );
        throw err;
      }

      // The save succeeded, so a failed heatmap refresh is not worth an error
      fetchEvent(slug).then(setEventData, (err) =>
        console.error("Error refreshing event:", err)
      );
    },
    [slug, eventId]
  );

  const { schedule, discard, hasUnsaved, sendPending, saving, lastSaved } =
    useAutosave(saveAvailability);

  // A pending change of a participant who lost access must not be retried
  useEffect(() => {
    if (!identity) discard();
  }, [identity, discard]);

  // Coming back to the tab: pick up changes made on other devices
  useEffect(() => {
    const onVisible = async () => {
      if (document.visibilityState !== "visible") return;
      if (hasUnsaved()) {
        sendPending();
        return;
      }

      const editsBefore = editCount.current;
      try {
        const data = await fetchEvent(slug);
        setEventData(data);
        if (participantId && editCount.current === editsBefore) {
          setSelectedSlots(
            getParticipantSlots(data.event, data.availability, participantId)
          );
        }
      } catch (err) {
        console.error("Error refreshing event:", err);
      }
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [slug, participantId, hasUnsaved, sendPending]);

  const handleJoinEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joiningEvent || !eventId) return;

    const name = participantName.trim();
    if (!name) {
      toast.error("Podaj swoje imię");
      return;
    }

    setJoiningEvent(true);

    try {
      const response = await fetch(`/api/events/${slug}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Wystąpił błąd");
      }

      const joined: ParticipantIdentity = {
        id: data.participant.id,
        token: data.token,
      };
      storeParticipant(eventId, joined, data.participant.name);

      // Load slots before enabling edits: an older participant may have some
      const refreshed = await fetchEvent(slug);
      setEventData(refreshed);
      setSelectedSlots(
        getParticipantSlots(refreshed.event, refreshed.availability, joined.id)
      );
      setParticipantName(data.participant.name);
      setIdentity(joined);
      setViewMode("edit");

      toast.success("Dołączyłeś do wydarzenia!");
    } catch (err) {
      console.error("Error joining event:", err);
      toast.error(
        err instanceof Error ? err.message : "Nie udało się dołączyć"
      );
    } finally {
      setJoiningEvent(false);
    }
  };

  const handleSelectionChange = useCallback(
    (slots: TimeSlot[]) => {
      if (!identity) return;
      editCount.current++;
      setSelectedSlots(slots);
      schedule({ identity, slots });
    },
    [identity, schedule]
  );

  const copyEditLink = async () => {
    if (!identity) return;
    const eventUrl = `${window.location.origin}/event/${slug}`;
    try {
      await navigator.clipboard.writeText(buildEditLink(eventUrl, identity));
      toast.success("Skopiowano Twój link do edycji. Nie udostępniaj go innym.");
    } catch {
      toast.error("Nie udało się skopiować linku");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !eventData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 text-center">
            <div className="text-4xl mb-4">😢</div>
            <h1 className="text-xl font-bold mb-2">
              {error || "Wydarzenie nie istnieje"}
            </h1>
            <p className="text-muted-foreground mb-4">
              Sprawdź czy link jest poprawny lub poproś organizatora o nowy link.
            </p>
            <Button asChild>
              <Link href="/">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Wróć na stronę główną
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { event, participants, availability, totalParticipants } = eventData;
  const participantNames = Object.fromEntries(
    participants.map((p) => [p.id, p.name])
  );

  return (
    <div className="min-h-screen bg-muted/30">
      {/* Header */}
      <header className="bg-background border-b sticky top-0 z-50">
        <div className="container py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold">{event.title}</h1>
              {event.description && (
                <p className="text-sm text-muted-foreground">
                  {event.description}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="secondary">
                <Users className="h-3 w-3 mr-1" />
                {totalParticipants} uczestników
              </Badge>
              {lastSaved && (
                <Badge variant="outline" className="text-green-600">
                  <CheckCircle className="h-3 w-3 mr-1" />
                  Zapisano
                </Badge>
              )}
              {saving && (
                <Badge variant="outline">
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  Zapisywanie...
                </Badge>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 mt-2 text-sm text-muted-foreground">
            <div className="flex items-center gap-1">
              <Calendar className="h-4 w-4" />
              <span>
                {format(parseISO(event.startDate), "d MMM", { locale: pl })}
                {event.startDate !== event.endDate && (
                  <>
                    {" - "}
                    {format(parseISO(event.endDate), "d MMM yyyy", {
                      locale: pl,
                    })}
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Clock className="h-4 w-4" />
              <span>
                {formatTimeForDisplay(event.startTime)} -{" "}
                {formatTimeForDisplay(event.endTime)} ({event.timezone})
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="container py-6 space-y-6">
        {/* Join form or participant info */}
        {!identity ? (
          <Card>
            <CardHeader>
              <CardTitle>Dołącz do wydarzenia</CardTitle>
              <CardDescription>
                Podaj swoje imię, aby zaznaczyć swoją dostępność
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="flex gap-4" onSubmit={handleJoinEvent}>
                <div className="flex-1">
                  <Label htmlFor="name" className="sr-only">
                    Twoje imię
                  </Label>
                  <Input
                    id="name"
                    placeholder="Twoje imię"
                    value={participantName}
                    onChange={(e) => setParticipantName(e.target.value)}
                    maxLength={50}
                  />
                </div>
                <Button type="submit" disabled={joiningEvent}>
                  {joiningEvent && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Dołącz
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="pt-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">
                    Zalogowano jako:
                  </p>
                  <p className="font-medium">{participantName}</p>
                </div>
                <Button variant="outline" size="sm" onClick={copyEditLink}>
                  <LinkIcon className="h-4 w-4 mr-2" />
                  Kopiuj mój link do edycji
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Time Grid */}
        <Card>
          <CardHeader>
            <CardTitle>
              {viewMode === "edit"
                ? "Zaznacz swoją dostępność"
                : "Wspólna dostępność"}
            </CardTitle>
            <CardDescription>
              {viewMode === "edit"
                ? (isMobile
                    ? "Dotknij sloty lub nagłówki dni, aby zaznaczać dostępność"
                    : "Kliknij i przeciągnij myszą albo dotykaj slotów i nagłówków dni")
                : "Ciemniejszy kolor = więcej osób dostępnych"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button
                variant={viewMode === "edit" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("edit")}
              >
                Edytuj dostępność
              </Button>
              <Button
                variant={viewMode === "view" ? "default" : "outline"}
                size="sm"
                onClick={() => setViewMode("view")}
              >
                Zobacz wszystkich
              </Button>
            </div>
            <AvailabilityLegend mode={viewMode} />
            {isMobile && viewMode === "edit" && participantId && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleSelectionChange(getAllSlots(event))}
                >
                  Zaznacz wszystko
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleSelectionChange([])}
                >
                  Wyczyść wszystko
                </Button>
              </div>
            )}
            <Separator />
            <TimeGrid
              startDate={event.startDate}
              endDate={event.endDate}
              startTime={event.startTime}
              endTime={event.endTime}
              slotDuration={event.slotDuration}
              selectedSlots={selectedSlots}
              onSelectionChange={handleSelectionChange}
              disabled={!identity}
              mode={viewMode}
              heatmapData={viewMode === "view" ? availability : undefined}
              totalParticipants={totalParticipants}
              participantNames={participantNames}
              isMobile={isMobile}
            />
          </CardContent>
        </Card>

        {/* Participants */}
        <Card>
          <CardContent className="pt-6">
            <ParticipantList
              participants={participants}
              currentParticipantId={participantId}
            />
          </CardContent>
        </Card>
      </main>

      {/* Footer */}
      <footer className="border-t bg-background py-4">
        <div className="container text-center text-sm text-muted-foreground">
          <Link href="/" className="hover:text-primary transition-colors">
            WhenWeFree
          </Link>{" "}
          - Znajdź wspólny czas ze znajomymi
        </div>
      </footer>
    </div>
  );
}
