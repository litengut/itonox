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
} from "@itonox/ai/types";

export type IndexEntry = {
  id: string;
  title?: string;
  terms: string;
  summary: string;
  description: string;
  tags: string[];
};
/** A note as sent to the indexer (see `indexInput` in the app). */
export type IndexInput = {
  kind: string;
  id: string;
  fingerprint: string;
  title: string;
  body: string;
};
