import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventStore } from "./fake-event-store";

vi.mock("server-only", () => ({}));
let store: FakeEventStore;
const audit = vi.fn(async () => undefined);
vi.mock("./deps", () => ({ getEventDeps: vi.fn(async () => ({ store, audit })) }));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const L1 = "aaaaaaaa-0000-4000-8000-000000000001";

beforeEach(() => {
  store = new FakeEventStore();
  audit.mockClear();
  store.profiles.set(A, "Admin");
  store.profiles.set(S1, "Seller");
  store.profiles.set(S2, "Seller");
  store.seedEvent({ id: "eeeeeeee-0000-4000-8000-000000000001", leadId: L1, createdBy: A, attendeeIds: [A, S1] });
});

describe("cleanupEventAttendeesAfterReassign", () => {
  const actor = { id: A, email: "a@x.test", role: "Admin" as const, companyMailbox: null };

  it("quita al Seller anterior y conserva Admins", async () => {
    const { cleanupEventAttendeesAfterReassign } = await import("./lead-reassign");
    await cleanupEventAttendeesAfterReassign(actor, L1, S2);
    expect([...store.events.values()][0].attendeeIds).toEqual([A]);
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("no propaga errores (fail-open)", async () => {
    const { cleanupEventAttendeesAfterReassign } = await import("./lead-reassign");
    store.listEventsByLeadPrivileged = async () => {
      throw new Error("db down");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(cleanupEventAttendeesAfterReassign(actor, L1, S2)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
