export type AvatarState = 'idle' | 'thinking' | 'speaking' | 'creating';

export type CoreGeometryType =
  | 'icosahedron'
  | 'octahedron'
  | 'torus_knot'
  | 'dodecahedron'
  | 'crystalline_lattice';

export type MemoryCategory =
  | 'concept'
  | 'fact'
  | 'goal'
  | 'insight'
  | 'emotion'
  | 'project';

export type MemoryPrefabType =
  | 'crystal'
  | 'orb'
  | 'monolith'
  | 'prism'
  | 'tesseract';

export type AtmosphereMood =
  | 'serene'
  | 'analytical'
  | 'inspired'
  | 'intense'
  | 'melancholic'
  | 'curious';

export interface AtmosphereState {
  mood: AtmosphereMood;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  particleSpeed: number;
  particleTurbulence: number;
  bloomIntensity: number;
  coreGeometry: CoreGeometryType;
  corePulseRate: number;
}

export interface MemorySpawnDirective {
  title: string;
  summary: string;
  category: MemoryCategory;
  importance: number;
  prefab: MemoryPrefabType;
  linkToTitles: string[];
}

export interface MemoryLinkDirective {
  fromTitle: string;
  toTitle: string;
  relation: string;
}

export interface WorldDirective {
  avatarState: AvatarState;
  atmosphere: AtmosphereState;
  spawnMemories: MemorySpawnDirective[];
  linkMemories: MemoryLinkDirective[];
  focusMemoryTitle?: string;
}

export interface AgentTurnResponse {
  reply: string;
  directive: WorldDirective;
  source: 'gemini' | 'local-sim';
  model?: string;
}

export type Vec3Tuple = [number, number, number];

export interface MemoryNode {
  id: string;
  title: string;
  summary: string;
  category: MemoryCategory;
  importance: number;
  prefab: MemoryPrefabType;
  position: Vec3Tuple;
  createdAt: number;
  lastFocusedAt: number;
  colorHex: string;
}

export interface MemoryEdge {
  id: string;
  fromId: string;
  toId: string;
  relation: string;
  strength: number;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  timestamp: number;
  directiveSummary?: string[];
  source?: 'gemini' | 'local-sim';
}

export interface CameraPose {
  position: Vec3Tuple;
  yaw: number;
  pitch: number;
}

export interface WorldSnapshot {
  version: 1;
  updatedAt: number;
  atmosphere: AtmosphereState;
  avatarState: AvatarState;
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  messages: ChatMessage[];
  cameraPose?: CameraPose;
}

export interface EngineTelemetry {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  nodeCount: number;
  edgeCount: number;
  particleCount: number;
  cameraPosition: Vec3Tuple;
}

export type ControlMode = 'explore' | 'dialogue';

export interface GeminiConfig {
  apiKey: string;
  model: string;
  useLocalSimulation: boolean;
}

export const DEFAULT_ATMOSPHERE: AtmosphereState = {
  mood: 'curious',
  primaryColor: '#38bdf8',
  secondaryColor: '#6366f1',
  accentColor: '#22d3ee',
  particleSpeed: 0.9,
  particleTurbulence: 0.55,
  bloomIntensity: 0.95,
  coreGeometry: 'icosahedron',
  corePulseRate: 1.0,
};

export const CATEGORY_COLOR_MAP: Record<MemoryCategory, string> = {
  concept: '#38bdf8',
  fact: '#34d399',
  goal: '#f59e0b',
  insight: '#c084fc',
  emotion: '#fb7185',
  project: '#22d3ee',
};

export const AVAILABLE_GEMINI_MODELS = [
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-3.1-pro-preview',
  'gemini-2.5-pro',
  'gemini-3.1-flash-lite-preview',
] as const;

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
