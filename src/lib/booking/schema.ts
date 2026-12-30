import { z } from "zod";
import {
  EVENT_LOCALES,
  BOOKING_FORMATS,
  BOOKING_KINDS,
  BOOKING_NOTES_MAX,
} from "@/lib/domain/event";
import { BOOKING_DURATIONS, isWithinOpeningHours } from "./availability";

const PHONE_RE = /^\+?[0-9()\s.-]{6,20}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/;

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v);
const emptyToUndef = (v: unknown) => {
  const c = clean(v);
  return c === "" || c === null ? undefined : c;
};

export const bookingSchema = z
  .object({
    name: z.preprocess(clean, z.string().min(2).max(100)),
    email: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
      z.string().max(320).regex(EMAIL_RE, "Email no válido"),
    ),
    company: z.preprocess(emptyToUndef, z.string().max(100).optional()),
    phone: z.preprocess(
      emptyToUndef,
      z.string().regex(PHONE_RE, "Teléfono no válido").optional(),
    ),
    kind: z.enum(BOOKING_KINDS),
    format: z.enum(BOOKING_FORMATS),
    duration: z.union(BOOKING_DURATIONS.map((d) => z.literal(d)) as [z.ZodLiteral<15>, z.ZodLiteral<30>, z.ZodLiteral<60>]),
    startsAt: z.iso.datetime({ offset: true }),
    subject: z.preprocess(emptyToUndef, z.string().max(120).optional()),
    notes: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v),
      z.string().max(BOOKING_NOTES_MAX).optional(),
    ),
    // Idioma de los correos al cliente. Cualquier valor desconocido se ignora
    // (queda en 'es'); nunca rechaza el payload actual de la landing.
    locale: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
      z.enum(EVENT_LOCALES).catch("es"),
    ),
    consent: z.literal(true),
    consentVersion: z.preprocess(clean, z.string().min(1).max(40)),
  })
  .superRefine((v, ctx) => {
    if (v.format === "audio" && !v.phone) {
      ctx.addIssue({ code: "custom", path: ["phone"], message: "El teléfono es obligatorio para audio" });
    }
    if (!isWithinOpeningHours(v.startsAt, v.duration)) {
      ctx.addIssue({
        code: "custom",
        path: ["startsAt"],
        message: "Fuera del horario de citas (L–V 09:00–14:00 y 16:00–19:00, Madrid)",
      });
    }
  });

export type BookingInput = z.infer<typeof bookingSchema>;
