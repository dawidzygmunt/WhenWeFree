import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  errorResponse,
  isUniqueViolation,
  parseBody,
  rateLimit,
} from "@/lib/api";
import { createEditToken } from "@/lib/edit-token";
import { createParticipantSchema, MAX_PARTICIPANTS } from "@/lib/validations";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

// GET /api/events/[slug]/participants - Get all participants
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;

    const event = await prisma.event.findUnique({
      where: { slug },
      include: {
        participants: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!event) {
      return NextResponse.json(
        { error: "Wydarzenie nie zostało znalezione" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      participants: event.participants.map((p: { id: string; name: string; createdAt: Date }) => ({
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
      })),
    });
  } catch (error) {
    console.error("Error fetching participants:", error);
    return NextResponse.json(
      { error: "Wystąpił błąd podczas pobierania uczestników" },
      { status: 500 }
    );
  }
}

// POST /api/events/[slug]/participants - Join the event under a free name
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const limited = rateLimit(request, "join", 30);
    if (limited) return limited;

    const { slug } = await params;
    const body = await parseBody(request, createParticipantSchema);
    if (body.response) return body.response;
    const { name } = body.data;

    const event = await prisma.event.findUnique({
      where: { slug },
      select: { id: true, _count: { select: { participants: true } } },
    });

    if (!event) {
      return errorResponse("Wydarzenie nie zostało znalezione", 404);
    }

    const { token, hash } = createEditToken();
    const eventId_name = { eventId: event.id, name };

    // Participants created before edit tokens existed have no hash.
    // The first person to join under such a name takes it over.
    const claimed = await prisma.participant.updateMany({
      where: { ...eventId_name, editTokenHash: null },
      data: { editTokenHash: hash },
    });

    if (claimed.count === 0) {
      if (event._count.participants >= MAX_PARTICIPANTS) {
        return errorResponse(
          `Wydarzenie ma już maksymalną liczbę uczestników (${MAX_PARTICIPANTS})`,
          409
        );
      }

      try {
        await prisma.participant.create({
          data: { ...eventId_name, editTokenHash: hash },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        return errorResponse(
          "To imię jest już zajęte. Jeśli to Ty, otwórz swój link do edycji. Jeśli nie, dodaj np. inicjał nazwiska.",
          409
        );
      }
    }

    const participant = await prisma.participant.findUniqueOrThrow({
      where: { eventId_name },
      select: { id: true, name: true },
    });

    return NextResponse.json({ participant, token }, { status: 201 });
  } catch (error) {
    console.error("Error creating participant:", error);
    return errorResponse("Wystąpił błąd podczas dodawania uczestnika", 500);
  }
}
