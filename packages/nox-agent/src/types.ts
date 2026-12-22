export type {
  AgentAttachment,
  AgentEvent,
  AgentRequest,
  AgentStep,
  AgentToolSpec,
  AgentUsage,
  CallTool,
  ToolCall,
  ToolReply,
} from "@nox/ai/types";

export type IndexEntry = {
  id: string;
  title?: string;
  terms: string;
  summary: string;
  description: string;
  tags: string[];
};
