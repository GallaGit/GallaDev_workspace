import "server-only";

import {
  TESTIMONIAL_ACTIONS,
  type Testimonial,
  type TestimonialAction,
  type TestimonialFilter,
  type TestimonialStatus,
  type TestimonialsResult,
} from "./types";

export const DEFAULT_LANDING_API_URL = "https://galladev.com";
const TIMEOUT_MS = 10_000;

export function landingApiUrl(): string {
  const raw = process.env.LANDING_API_URL?.trim() || DEFAULT_LANDING_API_URL;
  return raw.replace(/\/+$/, "");
}

export function testimonialsAdminSecret(): string {
  return process.env.TESTIMONIALS_ADMIN_SECRET?.trim() ?? "";
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function dateOrNull(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return typeof value === "string" && value.trim() ? value : null;
}

function normalizeStatus(value: unknown): TestimonialStatus {
  const v = typeof value === "string" ? value.toLowerCase() : "";
  if (v === "approved" || v === "rejected") return v;
  return "pending";
}

function normalizeItem(raw: unknown): Testimonial | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id =
    typeof r.id === "string" || typeof r.id === "number" ? String(r.id) : "";
  if (!id) return null;
  return {
    id,
    name: str(r.name),
    company: str(r.company),
    email: str(r.email),
    text: str(r.text),
    lang: str(r.lang),
    status: normalizeStatus(r.status),
    createdAt: dateOrNull(r.createdAt),
    approvedAt: dateOrNull(r.approvedAt),
    consent: typeof r.consent === "boolean" ? r.consent : null,
  };
}

/** Acepta un array directo o la lista envuelta en `testimonials` / `items`. */
export function parseTestimonialList(body: unknown): Testimonial[] | null {
  let list: unknown = body;
  if (!Array.isArray(body) && body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    list = Array.isArray(o.testimonials)
      ? o.testimonials
      : Array.isArray(o.items)
        ? o.items
        : null;
  }
  if (!Array.isArray(list)) return null;
  return list.map(normalizeItem).filter((t): t is Testimonial => t !== null);
}

type Prepared =
  | { ok: true; base: string; secret: string }
  | { ok: false; code: "not_configured"; missing: string };

function prepare(): Prepared {
  const secret = testimonialsAdminSecret();
  if (!secret) {
    return { ok: false, code: "not_configured", missing: "TESTIMONIALS_ADMIN_SECRET" };
  }
  return { ok: true, base: landingApiUrl(), secret };
}

async function call(
  init: RequestInit,
  query: string,
  prep: Extract<Prepared, { ok: true }>,
): Promise<TestimonialsResult<Response>> {
  try {
    const res = await fetch(`${prep.base}/api/admin/testimonials${query}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${prep.secret}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) return { ok: false, code: "unauthorized", status: 401 };
    if (res.status === 503) {
      return { ok: false, code: "landing_unconfigured", status: 503 };
    }
    if (!res.ok) return { ok: false, code: "upstream_error", status: res.status };
    return { ok: true, data: res };
  } catch {
    return { ok: false, code: "unreachable" };
  }
}

export async function listTestimonials(
  status: TestimonialFilter,
): Promise<TestimonialsResult<Testimonial[]>> {
  const prep = prepare();
  if (!prep.ok) return prep;
  const res = await call(
    { method: "GET" },
    `?status=${encodeURIComponent(status)}`,
    prep,
  );
  if (!res.ok) return res;
  let body: unknown;
  try {
    body = await res.data.json();
  } catch {
    return { ok: false, code: "bad_response" };
  }
  const list = parseTestimonialList(body);
  if (!list) return { ok: false, code: "bad_response" };
  return { ok: true, data: list };
}

export async function moderateTestimonial(
  id: string,
  action: TestimonialAction,
): Promise<TestimonialsResult<null>> {
  if (!id || !TESTIMONIAL_ACTIONS.includes(action)) {
    return { ok: false, code: "bad_response" };
  }
  const prep = prepare();
  if (!prep.ok) return prep;
  const res = await call(
    { method: "POST", body: JSON.stringify({ id, action }) },
    "",
    prep,
  );
  if (!res.ok) return res;
  return { ok: true, data: null };
}
