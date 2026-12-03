import type { TeamMember } from "@/app/api/team/route";

export type ResponsibleLabel =
  | { kind: "member"; text: string }
  | { kind: "you" | "other" | "unknown" | "loading" };

/**
 * Etiqueta segura para un responsableId que no está entre las opciones del
 * selector: nunca devuelve el UUID. Seller/Viewer solo ven "Tú"/"Otra persona".
 */
export function resolveResponsibleLabel(args: {
  responsibleId: string;
  isAdmin: boolean;
  userId: string | null;
  team: TeamMember[];
  teamLoaded: boolean;
  /** Sesión (rol/id) aún sin resolver: no se sabe si es Admin ni quién es. */
  sessionReady?: boolean;
}): ResponsibleLabel {
  const { responsibleId, isAdmin, userId, team, teamLoaded } = args;
  if (args.sessionReady === false) return { kind: "loading" };
  if (userId && responsibleId === userId) return { kind: "you" };
  if (!isAdmin) return { kind: "other" };
  const member = team.find((m) => m.id === responsibleId);
  if (member?.email) return { kind: "member", text: member.email };
  if (!teamLoaded) return { kind: "loading" };
  return { kind: "unknown" };
}
