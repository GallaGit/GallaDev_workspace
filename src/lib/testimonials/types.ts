export type TestimonialStatus = "pending" | "approved" | "rejected";
export type TestimonialFilter = TestimonialStatus | "all";
export type TestimonialAction = "approve" | "reject" | "delete";

export const TESTIMONIAL_FILTERS: readonly TestimonialFilter[] = [
  "pending",
  "approved",
  "rejected",
  "all",
];
export const TESTIMONIAL_ACTIONS: readonly TestimonialAction[] = [
  "approve",
  "reject",
  "delete",
];

export interface Testimonial {
  id: string;
  name: string;
  company: string;
  email: string;
  text: string;
  lang: string;
  status: TestimonialStatus;
  createdAt: string | null;
  approvedAt: string | null;
  consent: boolean | null;
}

/** Códigos que la UI traduce a un mensaje; `detail` solo para diagnóstico. */
export type TestimonialsErrorCode =
  | "not_configured"
  | "unauthorized"
  | "landing_unconfigured"
  | "bad_response"
  | "unreachable"
  | "upstream_error";

export type TestimonialsResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: TestimonialsErrorCode; missing?: string; status?: number };
