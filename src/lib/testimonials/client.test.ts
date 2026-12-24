import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listTestimonials,
  moderateTestimonial,
  parseTestimonialList,
} from "./client";

const item = {
  id: "t1",
  name: "Ana",
  company: "Acme",
  email: "ana@example.com",
  text: "Genial",
  lang: "es",
  status: "pending",
  createdAt: "2026-01-01T00:00:00Z",
  approvedAt: null,
  consent: true,
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("LANDING_API_URL", "https://landing.test/");
  vi.stubEnv("TESTIMONIALS_ADMIN_SECRET", "s3cret");
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("parseTestimonialList", () => {
  it("acepta array directo y listas envueltas", () => {
    expect(parseTestimonialList([item])).toHaveLength(1);
    expect(parseTestimonialList({ testimonials: [item] })).toHaveLength(1);
    expect(parseTestimonialList({ items: [item] })).toHaveLength(1);
  });

  it("rechaza formatos desconocidos y descarta entradas sin id", () => {
    expect(parseTestimonialList({ data: [] })).toBeNull();
    expect(parseTestimonialList("x")).toBeNull();
    expect(parseTestimonialList([item, { name: "sin id" }, null])).toHaveLength(1);
  });

  it("normaliza estado desconocido a pending", () => {
    expect(parseTestimonialList([{ ...item, status: "???" }])?.[0].status).toBe(
      "pending",
    );
  });
});

describe("listTestimonials", () => {
  it("llama a la landing con bearer y status", async () => {
    fetchMock.mockResolvedValue(Response.json({ items: [item] }));
    const res = await listTestimonials("approved");
    expect(res).toMatchObject({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://landing.test/api/admin/testimonials?status=approved");
    expect(init.headers.Authorization).toBe("Bearer s3cret");
  });

  it("sin secreto no llama a la landing", async () => {
    vi.stubEnv("TESTIMONIALS_ADMIN_SECRET", "");
    const res = await listTestimonials("all");
    expect(res).toEqual({
      ok: false,
      code: "not_configured",
      missing: "TESTIMONIALS_ADMIN_SECRET",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("usa galladev.com por defecto", async () => {
    vi.stubEnv("LANDING_API_URL", "");
    fetchMock.mockResolvedValue(Response.json([]));
    await listTestimonials("all");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://galladev.com/api/admin/testimonials?status=all",
    );
  });

  it("mapea 401 y 503", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 401 }));
    expect(await listTestimonials("all")).toMatchObject({
      ok: false,
      code: "unauthorized",
    });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await listTestimonials("all")).toMatchObject({
      ok: false,
      code: "landing_unconfigured",
    });
  });

  it("distingue otros errores, JSON inválido y red caída", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    expect(await listTestimonials("all")).toMatchObject({ code: "upstream_error" });
    fetchMock.mockResolvedValueOnce(new Response("no json", { status: 200 }));
    expect(await listTestimonials("all")).toMatchObject({ code: "bad_response" });
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect(await listTestimonials("all")).toMatchObject({ code: "unreachable" });
  });
});

describe("moderateTestimonial", () => {
  it("envía id y action por POST", async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    const res = await moderateTestimonial("t1", "approve");
    expect(res.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://landing.test/api/admin/testimonials");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ id: "t1", action: "approve" });
  });

  it("mapea 401/503 y rechaza acciones inválidas", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 401 }));
    expect(await moderateTestimonial("t1", "delete")).toMatchObject({
      code: "unauthorized",
    });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await moderateTestimonial("t1", "reject")).toMatchObject({
      code: "landing_unconfigured",
    });
    // @ts-expect-error acción fuera del contrato
    expect(await moderateTestimonial("t1", "publish")).toMatchObject({ ok: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
