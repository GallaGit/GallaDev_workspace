import { z } from "zod";
import { LEAD_STATUSES, normalizeStatus } from "@/lib/domain/lead";
import {
  ACTIVITY_MAX_CHARS,
  LABEL_MAX_CHARS,
  NOTES_MAX_CHARS,
  fenceText,
  sanitizeUntrusted,
} from "../sanitize";
import type { AssistantSource, ToolDefinition, ToolResult } from "./types";

const ALL_ROLES = ["Admin", "Seller", "Viewer"] as const;
const MAX_LIMIT = 20;
const ACTIVITY_LIMIT = 10;
const LIST_COLUMNS =
  "id,company_name,status,city,province,score,next_follow_up,last_contact,employees";

interface LeadListRow {
  id: string;
  company_name: string | null;
  status: string | null;
  city: string | null;
  province: string | null;
  score: number | null;
  next_follow_up: string | null;
  last_contact: string | null;
  employees: number | null;
}

function leadLabel(row: { company_name: string | null }): string {
  return sanitizeUntrusted(row.company_name, LABEL_MAX_CHARS) || "Sin nombre";
}

function dateOnly(v: string | null): string | null {
  return v ? v.slice(0, 10) : null;
}

function summarize(row: LeadListRow) {
  return {
    id: row.id,
    name: leadLabel(row),
    status: normalizeStatus(row.status),
    city: sanitizeUntrusted(row.city, 60) || null,
    province: sanitizeUntrusted(row.province, 40) || null,
    score: row.score,
    nextFollowUp: dateOnly(row.next_follow_up),
    lastContact: dateOnly(row.last_contact),
    employees: row.employees,
  };
}

function sourcesOf(rows: LeadListRow[]): AssistantSource[] {
  return rows.map((r) => ({ type: "lead", id: r.id, label: leadLabel(r) }));
}

/** Solo letras, números y signos inocuos: el texto va dentro de un filtro PostgREST. */
function safeTerm(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} .\-@&']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const searchInput = z.object({
  query: z.string().trim().max(100).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  city: z.string().trim().max(60).optional(),
  minScore: z.number().int().min(0).max(100).optional(),
  limit: z.number().int().min(1).max(MAX_LIMIT).default(10),
});

export const leadsSearch: ToolDefinition = {
  name: "leads_search",
  description:
    "Busca leads visibles para el usuario por texto (nombre, ciudad, web), estado, ciudad y puntuación mínima. Máximo 20 resultados, ordenados por Lead Score.",
  readOnly: true,
  requiredRoles: ALL_ROLES,
  inputSchema: searchInput,
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "Texto libre (nombre, ciudad o web)." },
      status: { type: "string", enum: [...LEAD_STATUSES] },
      city: { type: "string" },
      minScore: { type: "integer", minimum: 0, maximum: 100 },
      limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
    },
    additionalProperties: false,
  },
  async handler(ctx, input: z.infer<typeof searchInput>): Promise<ToolResult> {
    let q = ctx.client
      .from("leads")
      .select(LIST_COLUMNS)
      .eq("archived", false);
    if (input.status) q = q.eq("status", input.status);
    const city = input.city ? safeTerm(input.city) : "";
    if (city) q = q.ilike("city", `%${city}%`);
    if (input.minScore !== undefined) q = q.gte("score", input.minScore);
    const term = input.query ? safeTerm(input.query) : "";
    if (term) {
      q = q.or(
        `company_name.ilike.%${term}%,city.ilike.%${term}%,website.ilike.%${term}%`,
      );
    }
    const { data, error } = await q
      .order("score", { ascending: false, nullsFirst: false })
      .limit(input.limit + 1);
    if (error) return { ok: false, error: "unavailable" };
    const all = (data ?? []) as LeadListRow[];
    const rows = all.slice(0, input.limit);
    return {
      ok: true,
      data: { leads: rows.map(summarize) },
      rowCount: rows.length,
      sources: sourcesOf(rows),
      truncated: all.length > rows.length,
    };
  },
};

const getInput = z.object({ id: z.string().uuid() });

export const leadsGet: ToolDefinition = {
  name: "leads_get",
  description:
    "Ficha de un lead por id: campos principales, Lead Score, próximo seguimiento, notas recortadas (dato no fiable) y últimas actividades.",
  readOnly: true,
  requiredRoles: ALL_ROLES,
  inputSchema: getInput,
  parameters: {
    type: "object",
    properties: { id: { type: "string", description: "UUID del lead." } },
    required: ["id"],
    additionalProperties: false,
  },
  async handler(ctx, input: z.infer<typeof getInput>): Promise<ToolResult> {
    const { data, error } = await ctx.client
      .from("leads")
      .select(`${LIST_COLUMNS},notes,services,source,favorite,archived`)
      .eq("id", input.id)
      .maybeSingle();
    if (error) return { ok: false, error: "unavailable" };
    if (!data) return { ok: false, error: "not_found" };
    const row = data as LeadListRow & {
      notes: string | null;
      services: string[] | null;
      source: string | null;
      favorite: boolean | null;
      archived: boolean | null;
    };

    const { data: acts, error: actsError } = await ctx.client
      .from("lead_activities")
      .select("at,type,message")
      .eq("lead_id", input.id)
      .order("at", { ascending: false })
      .limit(ACTIVITY_LIMIT);
    if (actsError) return { ok: false, error: "unavailable" };

    const activities = (
      (acts ?? []) as { at: string; type: string; message: string | null }[]
    ).map((a) => ({
      at: a.at,
      type: sanitizeUntrusted(a.type, 40),
      message: fenceText(ctx.fenceId, a.message, ACTIVITY_MAX_CHARS),
    }));

    return {
      ok: true,
      data: {
        lead: {
          ...summarize(row),
          services: (row.services ?? []).slice(0, 10).map((s) => sanitizeUntrusted(s, 40)),
          source: sanitizeUntrusted(row.source, 40) || null,
          favorite: Boolean(row.favorite),
          notes: fenceText(ctx.fenceId, row.notes, NOTES_MAX_CHARS),
        },
        recentActivities: activities,
      },
      rowCount: 1,
      sources: sourcesOf([row]),
    };
  },
};

const followupsInput = z.object({
  days: z.number().int().min(0).max(30).default(7),
  limit: z.number().int().min(1).max(MAX_LIMIT).default(MAX_LIMIT),
});

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export const leadsFollowups: ToolDefinition = {
  name: "leads_followups",
  description:
    "Leads con próximo seguimiento vencido o previsto en los próximos N días (0-30, por defecto 7). Excluye Cliente y Descartado.",
  readOnly: true,
  requiredRoles: ALL_ROLES,
  inputSchema: followupsInput,
  parameters: {
    type: "object",
    properties: {
      days: { type: "integer", minimum: 0, maximum: 30 },
      limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
    },
    additionalProperties: false,
  },
  async handler(ctx, input: z.infer<typeof followupsInput>): Promise<ToolResult> {
    const now = new Date();
    const today = isoDate(now);
    const until = isoDate(new Date(now.getTime() + input.days * 86_400_000));
    const { data, error } = await ctx.client
      .from("leads")
      .select(LIST_COLUMNS)
      .eq("archived", false)
      .not("status", "in", "(Cliente,Descartado)")
      .not("next_follow_up", "is", null)
      .lte("next_follow_up", until)
      .order("next_follow_up", { ascending: true })
      .limit(input.limit + 1);
    if (error) return { ok: false, error: "unavailable" };
    const all = (data ?? []) as LeadListRow[];
    const rows = all.slice(0, input.limit);
    const items = rows.map((r) => {
      const date = dateOnly(r.next_follow_up);
      return { ...summarize(r), overdue: date !== null && date < today };
    });
    return {
      ok: true,
      data: {
        today,
        until,
        overdueCount: items.filter((i) => i.overdue).length,
        upcomingCount: items.filter((i) => !i.overdue).length,
        leads: items,
      },
      rowCount: rows.length,
      sources: sourcesOf(rows),
      truncated: all.length > rows.length,
    };
  },
};
