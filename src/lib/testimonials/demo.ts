import type { Testimonial, TestimonialFilter } from "./types";

/** Reseñas ficticias del modo demo. Nunca se consulta la landing. */
export const DEMO_TESTIMONIALS: readonly Testimonial[] = [
  {
    id: "demo-resena-1",
    name: "Persona de ejemplo",
    company: "Empresa Ficticia S.L.",
    email: "ejemplo1@example.invalid",
    text: "Reseña de ejemplo (demo): un texto inventado para mostrar cómo se ve una reseña pendiente de revisión.",
    lang: "es",
    status: "pending",
    createdAt: "2026-01-15T10:00:00.000Z",
    approvedAt: null,
    consent: true,
  },
  {
    id: "demo-resena-2",
    name: "Sample Person",
    company: "Fictional Co.",
    email: "sample2@example.invalid",
    text: "Demo review: made-up text to show how a pending review looks. Not a real customer.",
    lang: "en",
    status: "pending",
    createdAt: "2026-01-12T16:30:00.000Z",
    approvedAt: null,
    consent: true,
  },
  {
    id: "demo-resena-3",
    name: "Cliente Inventado",
    company: "Ejemplo Demo S.A.",
    email: "ejemplo3@example.invalid",
    text: "Reseña de ejemplo (demo) ya aprobada. Datos ficticios, solo para enseñar la pantalla.",
    lang: "es",
    status: "approved",
    createdAt: "2026-01-05T09:00:00.000Z",
    approvedAt: "2026-01-06T09:00:00.000Z",
    consent: true,
  },
];

export function demoTestimonials(filter: TestimonialFilter): Testimonial[] {
  return DEMO_TESTIMONIALS.filter(
    (t) => filter === "all" || t.status === filter,
  ).map((t) => ({ ...t }));
}
