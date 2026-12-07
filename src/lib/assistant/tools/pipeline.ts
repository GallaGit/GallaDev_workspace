import { z } from "zod";
import { LEAD_STATUSES, normalizeStatus } from "@/lib/domain/lead";
import type { ToolDefinition, ToolResult } from "./types";

const PAGE = 1000;
const MAX_ROWS = 5000;

export interface PipelineRow {
  status: string | null;
  score: number | null;
  next_follow_up: string | null;
}

/** Cálculo puro sobre las filas que el usuario ve (RLS ya aplicado). */
export function computePipelineStats(rows: PipelineRow[], today: string) {
  const byStatus: Record<string, number> = Object.fromEntries(
    LEAD_STATUSES.map((s) => [s, 0]),
  );
  const scores: number[] = [];
  let overdue = 0;
  let dueToday = 0;
  let next7 = 0;
  let none = 0;
  const in7 = new Date(`${today}T00:00:00Z`);
  in7.setUTCDate(in7.getUTCDate() + 7);
  const limit7 = in7.toISOString().slice(0, 10);

  for (const row of rows) {
    const status = normalizeStatus(row.status);
    byStatus[status] += 1;
    if (typeof row.score === "number") scores.push(row.score);
    const closed = status === "Cliente" || status === "Descartado";
    const date = row.next_follow_up ? row.next_follow_up.slice(0, 10) : null;
    if (!date) {
      if (!closed) none += 1;
    } else if (!closed) {
      if (date < today) overdue += 1;
      else if (date === today) dueToday += 1;
      else if (date <= limit7) next7 += 1;
    }
  }

  const sum = scores.reduce((a, b) => a + b, 0);
  return {
    total: rows.length,
    byStatus,
    score: {
      scored: scores.length,
      unscored: rows.length - scores.length,
      average: scores.length ? Math.round((sum / scores.length) * 10) / 10 : null,
      min: scores.length ? Math.min(...scores) : null,
      max: scores.length ? Math.max(...scores) : null,
      highScore70plus: scores.filter((s) => s >= 70).length,
    },
    followUps: { overdue, dueToday, next7Days: next7, withoutFollowUp: none },
  };
}

const input = z.object({}).strict();

export const pipelineStats: ToolDefinition = {
  name: "pipeline_stats",
  description:
    "Estadísticas del pipeline sobre los leads visibles para el usuario: conteo por estado, resumen de Lead Score y seguimientos vencidos/próximos.",
  readOnly: true,
  requiredRoles: ["Admin", "Seller", "Viewer"],
  inputSchema: input,
  parameters: { type: "object", properties: {}, additionalProperties: false },
  async handler(ctx): Promise<ToolResult> {
    const rows: PipelineRow[] = [];
    let truncated = false;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await ctx.client
        .from("leads")
        .select("status,score,next_follow_up")
        .eq("archived", false)
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) return { ok: false, error: "unavailable" };
      const page = (data ?? []) as PipelineRow[];
      rows.push(...page);
      if (page.length < PAGE) break;
      if (rows.length >= MAX_ROWS) {
        truncated = true;
        break;
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      data: computePipelineStats(rows, today),
      rowCount: rows.length,
      sources: [],
      truncated,
    };
  },
};
