import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { nanoid } from "nanoid";
import prisma from "@/lib/prisma";
import { errorResponse, parseBody } from "@/lib/api";
import { isRateLimited } from "@/lib/rate-limit";
import { utcDateKey } from "@/lib/time-utils";
import { createEventSchema } from "@/lib/validations";

function serializeEvent<T extends { startDate: Date; endDate: Date }>(event: T) {
  return {
    ...event,
    startDate: utcDateKey(event.startDate),
    endDate: utcDateKey(event.endDate),
  };
}

// POST /api/events - Create a new event
export async function POST(request: NextRequest) {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json(
        { error: "Musisz być zalogowany, aby utworzyć wydarzenie" },
        { status: 401 }
      );
    }

    if (isRateLimited(`create-event:${userId}`, 20)) {
      return errorResponse("Zbyt wiele prób. Spróbuj ponownie za chwilę.", 429);
    }

    const body = await parseBody(request, createEventSchema);
    if (body.response) return body.response;
    const { data } = body;

    // Normally the Clerk webhook creates the user; this covers a late webhook.
    // The insert is skipped when the user exists, so parallel requests are safe.
    await prisma.user.createMany({
      data: {
        clerkId: userId,
        email: `${userId}@placeholder.com`, // Will be updated by webhook
      },
      skipDuplicates: true,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { clerkId: userId } });

    // Generate unique slug
    const slug = `${data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 30)}-${nanoid(8)}`;

    const event = await prisma.event.create({
      data: {
        slug,
        title: data.title,
        description: data.description || null,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate),
        startTime: data.startTime,
        endTime: data.endTime,
        slotDuration: data.slotDuration || 30,
        timezone: data.timezone || "Europe/Warsaw",
        creatorId: user.id,
      },
    });

    return NextResponse.json({ event: serializeEvent(event) }, { status: 201 });
  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json(
      { error: "Wystąpił błąd podczas tworzenia wydarzenia" },
      { status: 500 }
    );
  }
}

// GET /api/events - Get all events for the current user
export async function GET() {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json(
        { error: "Musisz być zalogowany" },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { clerkId: userId },
    });

    if (!user) {
      return NextResponse.json({ events: [] });
    }

    const events = await prisma.event.findMany({
      where: { creatorId: user.id },
      include: {
        _count: {
          select: { participants: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ events: events.map(serializeEvent) });
  } catch (error) {
    console.error("Error fetching events:", error);
    return NextResponse.json(
      { error: "Wystąpił błąd podczas pobierania wydarzeń" },
      { status: 500 }
    );
  }
}
