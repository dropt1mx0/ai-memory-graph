export type SourceType = "chatgpt" | "claude" | "gemini" | "codex" | "agent";
export type RoleType = "user" | "assistant" | "tool" | "system";
export type NodeType = "domain" | "subdomain" | "conversation" | "project";
export type EdgeType =
  | "hierarchy"
  | "entity_overlap"
  | "semantic"
  | "explicit_wikilink"
  | "project_link";

export interface CodeBlock {
  language: string;
  code: string;
}

export interface UnifiedMessage {
  role: RoleType;
  content: string;
  code_blocks: CodeBlock[];
  created_at?: string | null;
}

export interface UnifiedConversation {
  id: string;
  external_id?: string | null;
  source: SourceType;
  source_model?: string | null;
  title: string;
  created_at: string;
  updated_at?: string | null;
  messages: UnifiedMessage[];
  tags: string[];
  summary?: string | null;
  domain?: string | null;
  subdomain?: string | null;
  entities: string[];
  enrichment_status: "pending" | "processed" | "failed" | "skipped";
}

export interface ConversationSummary {
  id: string;
  source: SourceType;
  source_model?: string | null;
  title: string;
  created_at: string;
  domain: string;
  subdomain: string;
  tags: string[];
  entities: string[];
  summary?: string | null;
  enrichment_status: string;
}

export interface ProjectInfo {
  id: string;
  slug: string;
  name: string;
  description: string;
  readme_summary: string;
  github_url: string;
  homepage_url?: string | null;
  primary_language?: string | null;
  topics: string[];
  aliases: string[];
  stars: number;
  is_private: boolean;
  domain?: string | null;
  updated_at?: string | null;
  linked_conversation_ids: string[];
}

export interface ProjectSyncResult {
  username: string;
  projects_synced: number;
  project_links_created: number;
}

export interface SearchHit {
  id: string;
  source: SourceType;
  title: string;
  domain?: string | null;
  subdomain?: string | null;
  summary?: string | null;
  created_at: string;
  rank: number;
}

export interface BacklinkItem {
  id: string;
  title: string;
  source: SourceType;
  domain?: string | null;
  subdomain?: string | null;
  link_type: "entity_overlap" | "semantic" | "explicit_wikilink";
  weight: number;
  shared_entities: string[];
}

export interface GraphNode {
  id: string;
  label: string;
  node_type: NodeType;
  source?: SourceType | null;
  domain?: string | null;
  subdomain?: string | null;
  val: number;
  primary_language?: string | null;
  stars?: number | null;
  github_url?: string | null;
  homepage_url?: string | null;
  description?: string | null;
  // Runtime coordinates injected by d3-force / react-force-graph-2d
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
}

export interface GraphEdge {
  source: string | GraphNode;
  target: string | GraphNode;
  edge_type: EdgeType;
  weight: number;
  label?: string | null;
}

export interface GraphResponse {
  nodes: GraphNode[];
  links: GraphEdge[];
}

export interface DatabaseStats {
  total_conversations: number;
  total_messages: number;
  total_entities: number;
  total_links: number;
  total_projects: number;
  by_source: Record<string, number>;
  by_domain: Record<string, number>;
}

export interface ImportRunResult {
  source: string;
  input_path: string;
  total_seen: number;
  inserted: number;
  skipped_duplicates: number;
  skipped_empty: number;
}

export interface EnrichmentRunResult {
  provider: string;
  classified_count: number;
  total_conversations: number;
  links_created: number;
  by_domain: Record<string, number>;
}

export interface ExportResult {
  vault_path: string;
  exported_files: number;
  domains_count: number;
  index_file: string;
}
