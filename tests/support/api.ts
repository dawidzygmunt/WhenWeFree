import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import * as eventsRoute from "@/app/api/events/route";
import * as eventRoute from "@/app/api/events/[slug]/route";
import * as participantsRoute from "@/app/api/events/[slug]/participants/route";
import * as availabilityRoute from "@/app/api/events/[slug]/availability/route";

let clientCount = 0;

interface RequestOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  ip?: string;
}

/** Each request comes from a new address, so the rate limit stays out of the way. */
export function request({ method = "GET", body, rawBody, ip }: RequestOptions = {}) {
  clientCount++;
  return new NextRequest("http://localhost/api", {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip ?? `10.${clientCount >> 16}.${(clientCount >> 8) & 255}.${clientCount & 255}`,
    },
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests assert the shape
async function read(response: Response): Promise<{ status: number; body: any }> {
  return { status: response.status, body: await response.json() };
}

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

export const api = {
  createEvent: async (body: unknown, options: RequestOptions = {}) =>
    read(await eventsRoute.POST(request({ method: "POST", body, ...options }))),
  listEvents: async () => read(await eventsRoute.GET()),
  getEvent: async (slug: string) => read(await eventRoute.GET(request(), params(slug))),
  deleteEvent: async (slug: string) =>
    read(await eventRoute.DELETE(request({ method: "DELETE" }), params(slug))),
  listParticipants: async (slug: string) =>
    read(await participantsRoute.GET(request(), params(slug))),
  join: async (slug: string, name: unknown, options: RequestOptions = {}) =>
    read(
      await participantsRoute.POST(
        request({ method: "POST", body: { name }, ...options }),
        params(slug)
      )
    ),
  getAvailability: async (slug: string) =>
    read(await availabilityRoute.GET(request(), params(slug))),
  save: async (slug: string, body: unknown, options: RequestOptions = {}) =>
    read(
      await availabilityRoute.PUT(
        request({ method: "PUT", body, ...options }),
        params(slug)
      )
    ),
};

export const validEvent = {
  title: "Piwo",
  startDate: "2027-01-10",
  endDate: "2027-01-12",
  startTime: 960,
  endTime: 1080,
  slotDuration: 30,
};

let eventCount = 0;

/** An event stored directly in the database, owned by `owner`. */
export async function seedEvent(change: object = {}, owner = "owner") {
  const slug = `event-${++eventCount}`;
  return prisma.event.create({
    data: {
      ...validEvent,
      slug,
      startDate: new Date(validEvent.startDate),
      endDate: new Date(validEvent.endDate),
      creator: {
        connectOrCreate: {
          where: { clerkId: owner },
          create: { clerkId: owner, email: `${owner}@example.com` },
        },
      },
      ...change,
    },
  });
}

/** Join and return what is needed to save availability. */
export async function joinAs(slug: string, name: string) {
  const { status, body } = await api.join(slug, name);
  if (status !== 201) throw new Error(`join failed: ${status} ${body.error}`);
  return { participantId: body.participant.id as string, token: body.token as string };
}
