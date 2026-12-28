import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { errorResponse, parseBody, rateLimit } from "@/lib/api";
import { dedupeSlots, isSlotInGrid } from "@/lib/availability";
import { verifyEditToken } from "@/lib/edit-token";
import { utcDateKey } from "@/lib/time-utils";
import { updateAvailabilitySchema } from "@/lib/validations";

type TransactionClient = Omit<typeof prisma, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

interface RouteParams {
  params: Promise<{ slug: string }>;
}

// GET /api/events/[slug]/availability - Get combined availability
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;

    const event = await prisma.event.findUnique({
      where: { slug },
      include: {
        participants: {
          include: {
            availabilities: true,
          },
        },
      },
    });

    if (!event) {
      return NextResponse.json(
        { error: "Wydarzenie nie zostało znalezione" },
        { status: 404 }
      );
    }

    // Build availability heatmap
    const availability: Record<string, Record<number, string[]>> = {};
    const participantNames: Record<string, string> = {};

    for (const participant of event.participants) {
      participantNames[participant.id] = participant.name;

      for (const slot of participant.availabilities) {
        const dateKey = utcDateKey(slot.date);

        if (!availability[dateKey]) {
          availability[dateKey] = {};
        }

        if (!availability[dateKey][slot.startTime]) {
          availability[dateKey][slot.startTime] = [];
        }

        availability[dateKey][slot.startTime].push(participant.id);
      }
    }

    return NextResponse.json({
      availability,
      participantNames,
      totalParticipants: event.participants.length,
    });
  } catch (error) {
    console.error("Error fetching availability:", error);
    return NextResponse.json(
      { error: "Wystąpił błąd podczas pobierania dostępności" },
      { status: 500 }
    );
  }
}

// PUT /api/events/[slug]/availability - Replace the participant's availability
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const limited = rateLimit(request, "save", 300);
    if (limited) return limited;

    const { slug } = await params;
    const body = await parseBody(request, updateAvailabilitySchema);
    if (body.response) return body.response;
    const { participantId, token } = body.data;

    const participant = await prisma.participant.findFirst({
      where: { id: participantId, event: { slug } },
      select: { editTokenHash: true, event: true },
    });

    if (!participant || !verifyEditToken(token, participant.editTokenHash)) {
      return errorResponse("Nie masz uprawnień do edycji tej dostępności", 403);
    }

    const { event } = participant;
    const grid = {
      ...event,
      startDate: utcDateKey(event.startDate),
      endDate: utcDateKey(event.endDate),
    };
    const slots = dedupeSlots(body.data.slots);

    if (!slots.every((slot) => isSlotInGrid(grid, slot))) {
      return errorResponse("Wybrany termin jest poza zakresem wydarzenia", 400);
    }

    await prisma.$transaction(async (tx: TransactionClient) => {
      // Locking the participant makes concurrent saves run one after another.
      // Without it both would insert the same slots and one would fail.
      await tx.$queryRaw`SELECT "id" FROM "Participant" WHERE "id" = ${participantId} FOR UPDATE`;

      await tx.availability.deleteMany({ where: { participantId } });

      if (slots.length > 0) {
        await tx.availability.createMany({
          data: slots.map((slot) => ({
            participantId,
            date: new Date(slot.date),
            startTime: slot.time,
            endTime: slot.time + event.slotDuration,
          })),
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error updating availability:", error);
    return errorResponse("Wystąpił błąd podczas aktualizacji dostępności", 500);
  }
}
