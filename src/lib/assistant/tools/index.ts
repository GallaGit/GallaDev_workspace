import { leadsFollowups, leadsGet, leadsSearch } from "./leads";
import { pipelineStats } from "./pipeline";
import { createToolRegistry } from "./registry";

export { ToolRegistry, createToolRegistry, TOOL_TIMEOUT_MS } from "./registry";
export type { AssistantSource, ToolContext, ToolDefinition, ToolResult } from "./types";

/** Lista blanca de la Beta (A1): solo lecturas. */
export const A1_TOOLS = [leadsSearch, leadsGet, leadsFollowups, pipelineStats];

export function createA1Registry() {
  return createToolRegistry(A1_TOOLS);
}
