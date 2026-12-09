import { DefineAgentTool } from "../tools/agentTools/defineAgentTool.ts";
import { InvokeAgentTool } from "../tools/agentTools/invokeAgentTool.ts";
import { OrchestrateAgentsTool } from "../tools/agentTools/orchestrateAgentsTool.ts";
import { ApplyPatchTool } from "../tools/applyPatch.ts";
import { EditFileTool } from "../tools/editFile.ts";
import { FindFilesTool } from "../tools/findFiles.ts";
import { GitTool } from "../tools/gitTool.ts";
import { ListDirectoryTool } from "../tools/listDirectory.ts";
import { ReadFileTool } from "../tools/readFile.ts";
import { RunCommandTool } from "../tools/runCommand.ts";
import { SearchTextTool } from "../tools/searchText.ts";
import { DefaultToolRegistry } from "../tools/toolRegistry.ts";
import { UpdatePlanTool } from "../tools/updatePlan.ts";
import { WriteFileTool } from "../tools/writeFile.ts";
import type { CreateToolRegistryInput } from "./types/index.ts";

export function createToolRegistry(input: CreateToolRegistryInput) {
  const { commandTimeoutMs, auditLogger, clock } = input;
  const baseTools = createBaseTools(commandTimeoutMs);
  const baseRegistry = new DefaultToolRegistry(baseTools);
  return new DefaultToolRegistry([
    ...baseTools,
    new DefineAgentTool({ baseRegistry, auditLogger, clock }),
    new InvokeAgentTool(),
    new OrchestrateAgentsTool(),
  ]);
}

function createBaseTools(commandTimeoutMs: number) {
  return [
    new ReadFileTool(), new ListDirectoryTool(), new SearchTextTool(), new FindFilesTool(),
    new WriteFileTool(), new EditFileTool(), new ApplyPatchTool(), new UpdatePlanTool(),
    new RunCommandTool(commandTimeoutMs), new GitTool(),
  ];
}
