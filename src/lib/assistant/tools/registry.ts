import type { AppRole } from "@/lib/auth";
import type { ToolContext, ToolDefinition, ToolResult } from "./types";

export const TOOL_TIMEOUT_MS = 8_000;

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  /** Fail-closed: lanza si la herramienta no declara `readOnly: true`. */
  register(tool: ToolDefinition): void {
    if ((tool as { readOnly?: unknown }).readOnly !== true) {
      throw new Error(
        `Herramienta "${String((tool as { name?: unknown }).name)}" rechazada: falta readOnly: true`,
      );
    }
    if (!tool.name || this.tools.has(tool.name)) {
      throw new Error(`Herramienta duplicada o sin nombre: "${tool.name}"`);
    }
    this.tools.set(tool.name, tool);
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  /** Definiciones para Groq function calling. */
  llmTools(role: AppRole) {
    return [...this.tools.values()]
      .filter((t) => t.requiredRoles.includes(role))
      .map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
  }

  /** Valida entrada, comprueba rol (defensa en profundidad) y ejecuta con timeout. */
  async execute(
    name: string,
    rawInput: unknown,
    ctx: ToolContext,
    timeoutMs = TOOL_TIMEOUT_MS,
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) return { ok: false, error: "unknown_tool" };
    if (!tool.requiredRoles.includes(ctx.user.role)) {
      return { ok: false, error: "forbidden" };
    }
    const parsed = tool.inputSchema.safeParse(rawInput ?? {});
    if (!parsed.success) return { ok: false, error: "invalid_input" };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<ToolResult>((resolve) => {
      timer = setTimeout(
        () => resolve({ ok: false, error: "timeout" }),
        timeoutMs,
      );
    });
    try {
      return await Promise.race([
        tool.handler(ctx, parsed.data as never).catch(
          (): ToolResult => ({ ok: false, error: "unavailable" }),
        ),
        timeout,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export function createToolRegistry(tools: readonly ToolDefinition[]): ToolRegistry {
  const registry = new ToolRegistry();
  for (const tool of tools) registry.register(tool);
  return registry;
}
