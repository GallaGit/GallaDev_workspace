import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { BookingFormat, BookingKind, EventLocale, EventType } from "@/lib/domain/event";
import type { BusyInterval } from "./availability";

export interface PendingEventInsert {
  leadId: string;
  type: EventType;
  title: string;
  startsAt: string;
  endsAt: string;
  bookingKind: BookingKind;
  bookingFormat: BookingFormat;
  bookingNotes: string | null;
  locale: EventLocale;
  createdBy: string;
}

/** Acceso service-role acotado a la ingesta de citas web. */
export interface BookingStore {
  /** Solo intervalos de eventos `scheduled`/`pending`: nada más sale de aquí. */
  listBusy(fromIso: string, toIso: string): Promise<BusyInterval[]>;
  getDefaultAdminId(): Promise<string | null>;
  insertPendingEvent(row: PendingEventInsert): Promise<{ id: string }>;
}

export function getBookingStore(): BookingStore {
  const sb = createSupabaseAdminClient();
  return {
    async listBusy(fromIso, toIso) {
      const { data, error } = await sb
        .from("events")
        .select("starts_at,ends_at")
        .in("status", ["scheduled", "pending"])
        .lt("starts_at", toIso)
        .gt("ends_at", fromIso)
        .limit(5000);
      if (error) throw new Error(`events busy: ${error.message}`);
      return (data ?? []).map((r) => ({
        startsAt: String(r.starts_at),
        endsAt: String(r.ends_at),
      }));
    },
    async getDefaultAdminId() {
      const { data, error } = await sb
        .from("profiles")
        .select("id")
        .eq("role", "Admin")
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`profiles admin: ${error.message}`);
      return data ? String(data.id) : null;
    },
    async insertPendingEvent(row) {
      const { data, error } = await sb
        .from("events")
        .insert({
          lead_id: row.leadId,
          type: row.type,
          status: "pending",
          source: "landing",
          title: row.title,
          starts_at: row.startsAt,
          ends_at: row.endsAt,
          timezone: "Europe/Madrid",
          booking_kind: row.bookingKind,
          booking_format: row.bookingFormat,
          booking_notes: row.bookingNotes,
          locale: row.locale,
          created_by: row.createdBy,
        })
        .select("id")
        .single();
      if (error) throw new Error(`events insert: ${error.message}`);
      return { id: String(data.id) };
    },
  };
}
