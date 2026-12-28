import type { SessionUser } from "@/lib/auth";
import { SHARED_MAILBOX } from "./mailboxes";

export { SHARED_MAILBOX, isValidPersonalCompanyMailbox } from "./mailboxes";

/** Buzones que la cuenta puede ver y usar: compartido + el suyo personal. */
export function allowedMailboxesForUser(
  user: Pick<SessionUser, "role" | "companyMailbox">,
): string[] {
  if (user.role !== "Admin" && user.role !== "Seller") return [];
  return [SHARED_MAILBOX, ...(user.companyMailbox ? [user.companyMailbox] : [])];
}

export function canAccessMailbox(
  user: Pick<SessionUser, "role" | "companyMailbox">,
  mailbox: string | null | undefined,
): boolean {
  if (!mailbox) return false;
  return allowedMailboxesForUser(user).includes(mailbox.trim().toLowerCase());
}
