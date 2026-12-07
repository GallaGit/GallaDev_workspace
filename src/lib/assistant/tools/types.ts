import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZodType } from "zod";
import type { AppRole } from "@/lib/auth";

export interface AssistantSource {
  type: "lead";
  id: string;
  label: string;
}

export interface ToolContext {
  /** Cliente Supabase de la sesión del usuario (RLS). Nunca un cliente privilegiado. */
  client: SupabaseClient;
  user: { id: string; role: AppRole };
  /** Delimitador aleatorio de esta petición para bloques `<untrusted_data>`. */
  fenceId: string;
}

export type ToolResult =
  | {
      ok: true;
      data: unknown;
      rowCount: number;
      sources: AssistantSource[];
      truncated?: boolean;
    }
  | { ok: false; error: ToolErrorCode };

export type ToolErrorCode =
  | "invalid_input"
  | "not_found"
  | "forbidden"
  | "timeout"
  | "unavailable"
  | "unknown_tool";

export interface ToolDefinition {
  name: string;
  description: string;
  /** Obligatorio y literal: el registro rechaza cualquier herramienta sin él. */
  readOnly: true;
  requiredRoles: readonly AppRole[];
  inputSchema: ZodType;
  /** JSON Schema para function calling (espejo de `inputSchema`). */
  parameters: Record<string, unknown>;
  handler(ctx: ToolContext, input: never): Promise<ToolResult>;
}
