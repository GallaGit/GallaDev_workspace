import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FakeEventStore } from "./fake-event-store";

vi.mock("server-only", () => ({}));

const sendCompose = vi.fn();
vi.mock("@/lib/email/send-compose", () => ({ sendCompose: (...a: unknown[]) => sendCompose(...a) }));
const flags = vi.hoisted(() => ({ authDisabled: false, visitor: false }));
vi.mock("@/lib/auth", () => ({ isAuthDisabled: () => flags.authDisabled }));
vi.mock("@/lib/demo/visitor-request", () => ({ isVisitorRequest: async () => flags.visitor }));

import { sendApprovalConfirmation } from "./booking-confirmation";

const LEAD = "aaaaaaaa-0000-4000-8000-000000000001";
let leadEmail: string | null;
let leadError: boolean;
const admin = () =>
  ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            leadError ? { data: null, error: { message: "x" } } : { data: { email: leadEmail }, error: null },
        }),
      }),
    }),
  }) as unknown as SupabaseClient;

const event = new FakeEventStore().seedEvent({
  id: "eeeeeeee-0000-4000-8000-000000000001",
  createdBy: "u",
  leadId: LEAD,
  status: "scheduled",
  meetingUrl: "https://whereby.com/sala",
  bookingNotes: "NOTA INTERNA SECRETA",
  title: "Título interno",
});
const actor = { id: "u", role: "Admin" };

beforeEach(() => {
  sendCompose.mockReset().mockResolvedValue({ sent: true, threadId: "t", messageId: "m" });
  flags.authDisabled = false;
  flags.visitor = false;
  leadEmail = "Cliente@Example.com";
  leadError = false;
});

describe("sendApprovalConfirmation", () => {
  it("envía desde hola@ por sendCompose, ligado al lead, con .ics y sin notas internas", async () => {
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "sent" });
    expect(sendCompose).toHaveBeenCalledTimes(1);
    const input = sendCompose.mock.calls[0][1];
    expect(input).toMatchObject({ mailbox: "hola@galladev.com", to: "cliente@example.com", leadId: LEAD });
    expect(input.attachments).toHaveLength(1);
    expect(input.attachments[0].filename).toMatch(/\.ics$/);
    const blob = JSON.stringify(input) + input.attachments[0].content.toString();
    expect(blob).not.toContain("NOTA INTERNA");
    expect(blob).not.toContain("Título interno");
    expect(input.trustedHtml).toContain("https://whereby.com/sala");
  });

  it("sin email del lead: no envía y lo indica", async () => {
    leadEmail = null;
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "skipped", reason: "no_email" });
    leadEmail = "no-es-email";
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "skipped", reason: "no_email" });
    expect(sendCompose).not.toHaveBeenCalled();
  });

  it("demo / auth desactivado nunca envía", async () => {
    flags.visitor = true;
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "skipped", reason: "demo" });
    flags.visitor = false;
    flags.authDisabled = true;
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "skipped", reason: "demo" });
    expect(sendCompose).not.toHaveBeenCalled();
  });

  it("Viewer no envía", async () => {
    expect(await sendApprovalConfirmation(admin, { event, actor: { id: "v", role: "Viewer" } })).toEqual({
      status: "skipped",
      reason: "not_allowed",
    });
  });

  it("fallo de envío o excepción: failed, sin lanzar", async () => {
    sendCompose.mockResolvedValueOnce({ sent: false, reason: "send-failed" });
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "failed", reason: "send-failed" });
    sendCompose.mockRejectedValueOnce(new Error("boom"));
    expect(await sendApprovalConfirmation(admin, { event, actor })).toEqual({ status: "failed", reason: "exception" });
    leadError = true;
    expect(await sendApprovalConfirmation(admin, { event, actor })).toMatchObject({ status: "failed" });
  });
});
