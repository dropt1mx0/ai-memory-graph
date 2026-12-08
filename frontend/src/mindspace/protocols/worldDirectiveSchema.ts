import { Type, type Schema } from '@google/genai';
import {
  CATEGORY_COLOR_MAP,
  DEFAULT_ATMOSPHERE,
  type AgentTurnResponse,
  type AtmosphereMood,
  type AtmosphereState,
  type AvatarState,
  type CoreGeometryType,
  type MemoryCategory,
  type MemoryLinkDirective,
  type MemoryPrefabType,
  type MemorySpawnDirective,
  type WorldDirective,
} from '../types/world';

const AVATAR_STATES: readonly AvatarState[] = ['idle', 'thinking', 'speaking', 'creating'];
const CORE_GEOMETRIES: readonly CoreGeometryType[] = [
  'icosahedron',
  'octahedron',
  'torus_knot',
  'dodecahedron',
  'crystalline_lattice',
];
const MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'concept',
  'fact',
  'goal',
  'insight',
  'emotion',
  'project',
];
const MEMORY_PREFABS: readonly MemoryPrefabType[] = [
  'crystal',
  'orb',
  'monolith',
  'prism',
  'tesseract',
];
const ATMOSPHERE_MOODS: readonly AtmosphereMood[] = [
  'serene',
  'analytical',
  'inspired',
  'intense',
  'melancholic',
  'curious',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Gemini Structured Output Schema.
 * Intentionally excludes raw 3D coordinates or geometry code so placement
 * and prefab rendering remain 100% deterministic in the client engine.
 */
export const GEMINI_WORLD_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Concise, insightful natural-language response to the user in the language of the prompt.',
    },
    directive: {
      type: Type.OBJECT,
      properties: {
        avatarState: {
          type: Type.STRING,
          enum: [...AVATAR_STATES],
          description:
            'State after generating the response. Use "creating" when spawning new memory nodes, otherwise "speaking".',
        },
        atmosphere: {
          type: Type.OBJECT,
          properties: {
            mood: {
              type: Type.STRING,
              enum: [...ATMOSPHERE_MOODS],
            },
            primaryColor: {
              type: Type.STRING,
              description: 'Primary shader hex color (#RRGGBB) matching conversation tone.',
            },
            secondaryColor: {
              type: Type.STRING,
              description: 'Secondary shader hex color (#RRGGBB).',
            },
            accentColor: {
              type: Type.STRING,
              description: 'Luminous accent hex color (#RRGGBB) for energy pulses.',
            },
            particleSpeed: {
              type: Type.NUMBER,
              description: 'Thought particle flow speed from 0.25 to 3.5.',
            },
            particleTurbulence: {
              type: Type.NUMBER,
              description: 'Curl/turbulence intensity from 0.1 to 2.0.',
            },
            bloomIntensity: {
              type: Type.NUMBER,
              description: 'Selective bloom intensity from 0.4 to 1.8.',
            },
            coreGeometry: {
              type: Type.STRING,
              enum: [...CORE_GEOMETRIES],
              description: 'Semantic core topology preset.',
            },
            corePulseRate: {
              type: Type.NUMBER,
              description: 'Core oscillation frequency from 0.5 to 3.5.',
            },
          },
          required: [
            'mood',
            'primaryColor',
            'secondaryColor',
            'accentColor',
            'particleSpeed',
            'particleTurbulence',
            'bloomIntensity',
            'coreGeometry',
            'corePulseRate',
          ],
        },
        spawnMemories: {
          type: Type.ARRAY,
          description:
            'New semantic memory nodes to materialize in the 3D mindspace (0 to 3 per turn). Never include coordinates.',
          items: {
            type: Type.OBJECT,
            properties: {
              title: {
                type: Type.STRING,
                description: 'Short memorable node title (2 to 5 words).',
              },
              summary: {
                type: Type.STRING,
                description: '1-2 sentence synthesis of the memory.',
              },
              category: {
                type: Type.STRING,
                enum: [...MEMORY_CATEGORIES],
              },
              importance: {
                type: Type.INTEGER,
                description: 'Importance rank from 1 (subtle) to 5 (foundational).',
              },
              prefab: {
                type: Type.STRING,
                enum: [...MEMORY_PREFABS],
                description: 'Visual prefab archetype.',
              },
              linkToTitles: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Titles of existing or co-spawned memory nodes to connect via synapses.',
              },
            },
            required: ['title', 'summary', 'category', 'importance', 'prefab', 'linkToTitles'],
          },
        },
        linkMemories: {
          type: Type.ARRAY,
          description: 'Additional synaptic links between existing memories.',
          items: {
            type: Type.OBJECT,
            properties: {
              fromTitle: { type: Type.STRING },
              toTitle: { type: Type.STRING },
              relation: { type: Type.STRING },
            },
            required: ['fromTitle', 'toTitle', 'relation'],
          },
        },
        focusMemoryTitle: {
          type: Type.STRING,
          description: 'Optional existing memory title to highlight in 3D space.',
        },
      },
      required: ['avatarState', 'atmosphere', 'spawnMemories', 'linkMemories'],
    },
  },
  required: ['reply', 'directive'],
};

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (HEX_COLOR_RE.test(trimmed)) {
      return trimmed.toLowerCase();
    }
  }
  return fallback;
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  return fallback;
}

function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function normalizeAtmosphere(
  raw: unknown,
  fallback: AtmosphereState = DEFAULT_ATMOSPHERE,
): AtmosphereState {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    mood: pickEnum(obj.mood, ATMOSPHERE_MOODS, fallback.mood),
    primaryColor: sanitizeHexColor(obj.primaryColor, fallback.primaryColor),
    secondaryColor: sanitizeHexColor(obj.secondaryColor, fallback.secondaryColor),
    accentColor: sanitizeHexColor(obj.accentColor, fallback.accentColor),
    particleSpeed: clamp(Number(obj.particleSpeed), 0.2, 4.0, fallback.particleSpeed),
    particleTurbulence: clamp(
      Number(obj.particleTurbulence),
      0.05,
      2.0,
      fallback.particleTurbulence,
    ),
    bloomIntensity: clamp(Number(obj.bloomIntensity), 0.35, 2.0, fallback.bloomIntensity),
    coreGeometry: pickEnum(obj.coreGeometry, CORE_GEOMETRIES, fallback.coreGeometry),
    corePulseRate: clamp(Number(obj.corePulseRate), 0.5, 4.0, fallback.corePulseRate),
  };
}

function normalizeSpawnDirective(raw: unknown): MemorySpawnDirective | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const title = sanitizeText(obj.title, 72);
  if (!title) return null;

  const category = pickEnum(obj.category, MEMORY_CATEGORIES, 'concept');
  const prefab = pickEnum(obj.prefab, MEMORY_PREFABS, categoryToDefaultPrefab(category));
  const summary = sanitizeText(obj.summary, 340, title);
  const importance = Math.round(clamp(Number(obj.importance), 1, 5, 3));
  const linkToTitles = Array.isArray(obj.linkToTitles)
    ? obj.linkToTitles
        .map((t) => sanitizeText(t, 72))
        .filter((t) => t.length > 0 && t.toLowerCase() !== title.toLowerCase())
        .slice(0, 6)
    : [];

  return {
    title,
    summary,
    category,
    importance,
    prefab,
    linkToTitles,
  };
}

function normalizeLinkDirective(raw: unknown): MemoryLinkDirective | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const fromTitle = sanitizeText(obj.fromTitle, 72);
  const toTitle = sanitizeText(obj.toTitle, 72);
  if (!fromTitle || !toTitle || fromTitle.toLowerCase() === toTitle.toLowerCase()) {
    return null;
  }
  const relation = sanitizeText(obj.relation, 48, 'relates_to');
  return { fromTitle, toTitle, relation };
}

export function categoryToDefaultPrefab(category: MemoryCategory): MemoryPrefabType {
  switch (category) {
    case 'concept':
      return 'crystal';
    case 'fact':
      return 'prism';
    case 'goal':
      return 'monolith';
    case 'insight':
      return 'orb';
    case 'emotion':
      return 'orb';
    case 'project':
      return 'tesseract';
  }
}

export function categoryToColor(category: MemoryCategory): string {
  return CATEGORY_COLOR_MAP[category];
}

export function normalizeWorldDirective(
  raw: unknown,
  fallbackAtmosphere: AtmosphereState = DEFAULT_ATMOSPHERE,
): WorldDirective {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};

  const spawnMemories = Array.isArray(obj.spawnMemories)
    ? obj.spawnMemories
        .map(normalizeSpawnDirective)
        .filter((m): m is MemorySpawnDirective => m !== null)
        .slice(0, 4)
    : [];

  const linkMemories = Array.isArray(obj.linkMemories)
    ? obj.linkMemories
        .map(normalizeLinkDirective)
        .filter((l): l is MemoryLinkDirective => l !== null)
        .slice(0, 6)
    : [];

  const defaultAvatarState: AvatarState = spawnMemories.length > 0 ? 'creating' : 'speaking';
  const avatarState = pickEnum(obj.avatarState, AVATAR_STATES, defaultAvatarState);

  const focusMemoryTitle = sanitizeText(obj.focusMemoryTitle, 72) || undefined;

  return {
    avatarState,
    atmosphere: normalizeAtmosphere(obj.atmosphere, fallbackAtmosphere),
    spawnMemories,
    linkMemories,
    focusMemoryTitle,
  };
}

/**
 * Parses and validates raw JSON text returned by Gemini Structured Output.
 * Rejects any extraneous/untrusted fields (such as raw coordinates) by extracting
 * only validated semantic directives.
 */
export function parseGeminiAgentResponse(
  rawJsonText: string,
  fallbackAtmosphere: AtmosphereState,
  model: string,
): AgentTurnResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch {
    // Fallback if response was wrapped in markdown fences
    const stripped = rawJsonText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(stripped);
  }

  const obj = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const reply =
    typeof obj.reply === 'string' && obj.reply.trim().length > 0
      ? obj.reply.trim()
      : 'Директива сознания применена к пространству.';

  const directive = normalizeWorldDirective(obj.directive, fallbackAtmosphere);
  return {
    reply,
    directive,
    source: 'gemini',
    model,
  };
}
