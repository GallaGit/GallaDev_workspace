import type { SupabaseClient } from "@supabase/supabase-js";
import {
  COMPANY_MAILBOXES,
  SHARED_MAILBOX,
  isValidPersonalCompanyMailbox,
} from "./mailboxes";

/**
 * Buzones que aceptan correo entrante: hola@ + los asignados en
 * profiles.company_mailbox. Si la consulta falla se usa COMPANY_MAILBOXES.
 */
export async function loadInboundMailboxes(
  admin: SupabaseClient,
): Promise<string[]> {
  try {
    const { data, error } = await admin
      .from("profiles")
      .select("company_mailbox")
      .not("company_mailbox", "is", null);
    if (error) return [...COMPANY_MAILBOXES];
    const personal = ((data ?? []) as Array<{ company_mailbox: string | null }>)
      .map((row) => row.company_mailbox)
      .filter(isValidPersonalCompanyMailbox);
    return Array.from(new Set([SHARED_MAILBOX, ...personal]));
  } catch {
    return [...COMPANY_MAILBOXES];
  }
}
