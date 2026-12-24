import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/api-auth";
import { isVisitorRequest } from "@/lib/demo/visitor-request";
import {
  listTestimonials,
  moderateTestimonial,
} from "@/lib/testimonials/client";
import { demoTestimonials } from "@/lib/testimonials/demo";
import {
  TESTIMONIAL_ACTIONS,
  TESTIMONIAL_FILTERS,
  type TestimonialAction,
  type TestimonialFilter,
  type TestimonialsErrorCode,
  type TestimonialsResult,
} from "@/lib/testimonials/types";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

const HTTP_STATUS: Record<TestimonialsErrorCode, number> = {
  not_configured: 503,
  unauthorized: 502,
  landing_unconfigured: 502,
  bad_response: 502,
  unreachable: 502,
  upstream_error: 502,
};

function failure(result: Extract<TestimonialsResult<unknown>, { ok: false }>) {
  return NextResponse.json(
    {
      ok: false,
      code: result.code,
      ...(result.missing ? { missing: result.missing } : {}),
    },
    { status: HTTP_STATUS[result.code], headers: NO_STORE },
  );
}

/**
 * Proxy de moderación hacia la landing. El secreto vive solo aquí (servidor).
 * Visitante de la demo: datos ficticios, sin llamar a la landing.
 */
export async function GET(request: Request) {
  const visitor = await isVisitorRequest();
  const param = new URL(request.url).searchParams.get("status") ?? "pending";
  const status = TESTIMONIAL_FILTERS.includes(param as TestimonialFilter)
    ? (param as TestimonialFilter)
    : "pending";

  if (visitor) {
    return NextResponse.json(
      { ok: true, demo: true, testimonials: demoTestimonials(status) },
      { headers: NO_STORE },
    );
  }
  const denied = await requireApiRole(["Admin", "Seller"]);
  if (denied) return denied;

  const result = await listTestimonials(status);
  if (!result.ok) return failure(result);
  return NextResponse.json(
    { ok: true, demo: false, testimonials: result.data },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  const visitor = await isVisitorRequest();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const { id, action } = (body ?? {}) as { id?: unknown; action?: unknown };
  const valid =
    typeof id === "string" &&
    id.length > 0 &&
    TESTIMONIAL_ACTIONS.includes(action as TestimonialAction);

  if (visitor) {
    if (!valid) {
      return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, demo: true }, { headers: NO_STORE });
  }
  const denied = await requireApiRole(["Admin", "Seller"]);
  if (denied) return denied;
  if (!valid) {
    return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  }

  const result = await moderateTestimonial(id, action as TestimonialAction);
  if (!result.ok) return failure(result);
  return NextResponse.json({ ok: true, demo: false }, { headers: NO_STORE });
}
