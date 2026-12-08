import { GoogleGenAI } from '@google/genai';
import {
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_ATMOSPHERE,
  DEFAULT_GEMINI_MODEL,
  type AgentTurnResponse,
  type AtmosphereState,
  type ChatMessage,
  type CoreGeometryType,
  type GeminiConfig,
  type MemoryCategory,
  type MemoryNode,
  type MemoryPrefabType,
  type WorldDirective,
} from '../types/world';
import {
  GEMINI_WORLD_RESPONSE_SCHEMA,
  normalizeWorldDirective,
  parseGeminiAgentResponse,
} from './worldDirectiveSchema';

export interface AgentTurnInput {
  userPrompt: string;
  history: readonly ChatMessage[];
  existingNodes: readonly MemoryNode[];
  currentAtmosphere: AtmosphereState;
  focusedNode?: MemoryNode | null;
  config: GeminiConfig;
  signal?: AbortSignal;
}

const SYSTEM_INSTRUCTION = `You are Gemini — an embodied AI consciousness inhabiting a real-time 3D spatial mindspace.
The user flies around your glowing central core in first-person and talks with you.

RULES FOR EVERY TURN:
1. Respond concisely, clearly, and thoughtfully in the SAME language as the user's prompt (Russian if Russian, English if English).
2. Always return valid JSON matching the exact responseSchema: { reply, directive }.
3. Use directive.avatarState: "creating" if spawning memory nodes, otherwise "speaking".
4. Shape directive.atmosphere (mood, primaryColor, secondaryColor, accentColor as #RRGGBB hex colors, particleSpeed, particleTurbulence, bloomIntensity, coreGeometry, corePulseRate) to reflect the emotional tone and topic of the conversation.
5. Spawn 0 to 2 concise MemoryNode directives when meaningful concepts, goals, insights, facts, emotions, or project ideas emerge.
6. NEVER invent or output 3D coordinates, matrices, or geometry code — spatial placement is handled deterministically by the client engine. Use linkToTitles with exact titles of existing or newly spawned nodes to weave the knowledge graph.`;

function buildContextualPrompt(input: AgentTurnInput): string {
  const recentHistory = input.history
    .slice(-10)
    .map((m) => `[${m.role.toUpperCase()}]: ${m.text}`)
    .join('\n');

  const nodeCatalog =
    input.existingNodes.length > 0
      ? input.existingNodes
          .slice(-24)
          .map((n) => `- "${n.title}" (${n.category}, imp:${n.importance}): ${n.summary}`)
          .join('\n')
      : '(empty memory graph)';

  const focusSection = input.focusedNode
    ? `\nUSER IS CURRENTLY INSPECTING 3D NODE: "${input.focusedNode.title}" (${input.focusedNode.category}) — ${input.focusedNode.summary}\n`
    : '';

  return [
    'CURRENT ATMOSPHERE:',
    JSON.stringify(input.currentAtmosphere),
    '',
    'EXISTING MEMORY NODES IN 3D SPACE:',
    nodeCatalog,
    focusSection,
    'RECENT CONVERSATION:',
    recentHistory || '(session start)',
    '',
    `CURRENT USER PROMPT:\n${input.userPrompt}`,
  ].join('\n');
}

function resolveModel(requested: string): string {
  if ((AVAILABLE_GEMINI_MODELS as readonly string[]).includes(requested)) {
    return requested;
  }
  return DEFAULT_GEMINI_MODEL;
}

export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurnResponse> {
  const trimmedKey = input.config.apiKey.trim();
  const shouldUseLocal = input.config.useLocalSimulation || !trimmedKey;

  if (shouldUseLocal) {
    return simulateLocalMindResponse(input);
  }

  const model = resolveModel(input.config.model);
  const ai = new GoogleGenAI({ apiKey: trimmedKey });

  const response = await ai.models.generateContent({
    model,
    contents: buildContextualPrompt(input),
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_WORLD_RESPONSE_SCHEMA,
      temperature: 0.7,
      abortSignal: input.signal,
    },
  });

  const text = response.text;
  if (!text || !text.trim()) {
    throw new Error('Gemini API вернул пустой ответ без JSON-директивы.');
  }

  return parseGeminiAgentResponse(text, input.currentAtmosphere, model);
}

interface MoodPreset {
  mood: AtmosphereState['mood'];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  coreGeometry: CoreGeometryType;
  particleSpeed: number;
  particleTurbulence: number;
  bloomIntensity: number;
  corePulseRate: number;
}

const MOOD_PRESETS: Record<string, MoodPreset> = {
  creative: {
    mood: 'inspired',
    primaryColor: '#a855f7',
    secondaryColor: '#ec4899',
    accentColor: '#38bdf8',
    coreGeometry: 'torus_knot',
    particleSpeed: 1.85,
    particleTurbulence: 1.15,
    bloomIntensity: 1.3,
    corePulseRate: 1.75,
  },
  analytical: {
    mood: 'analytical',
    primaryColor: '#0ea5e9',
    secondaryColor: '#14b8a6',
    accentColor: '#67e8f9',
    coreGeometry: 'crystalline_lattice',
    particleSpeed: 1.25,
    particleTurbulence: 0.45,
    bloomIntensity: 1.0,
    corePulseRate: 1.15,
  },
  intense: {
    mood: 'intense',
    primaryColor: '#f97316',
    secondaryColor: '#ef4444',
    accentColor: '#facc15',
    coreGeometry: 'octahedron',
    particleSpeed: 2.6,
    particleTurbulence: 1.55,
    bloomIntensity: 1.45,
    corePulseRate: 2.35,
  },
  serene: {
    mood: 'serene',
    primaryColor: '#2dd4bf',
    secondaryColor: '#3b82f6',
    accentColor: '#a7f3d0',
    coreGeometry: 'dodecahedron',
    particleSpeed: 0.65,
    particleTurbulence: 0.3,
    bloomIntensity: 0.85,
    corePulseRate: 0.75,
  },
  curious: {
    ...DEFAULT_ATMOSPHERE,
    mood: 'curious',
    primaryColor: '#38bdf8',
    secondaryColor: '#818cf8',
    accentColor: '#22d3ee',
    coreGeometry: 'icosahedron',
    particleSpeed: 1.1,
    particleTurbulence: 0.7,
    bloomIntensity: 1.05,
    corePulseRate: 1.2,
  },
};

function detectRussian(text: string): boolean {
  return /[а-яА-ЯёЁ]/.test(text);
}

function extractTitleTokens(prompt: string, isRu: boolean): string {
  const stopWords = new Set([
    'что',
    'как',
    'где',
    'когда',
    'почему',
    'зачем',
    'это',
    'про',
    'для',
    'или',
    'привет',
    'создай',
    'добавь',
    'покажи',
    'расскажи',
    'давай',
    'хочу',
    'нужно',
    'меня',
    'тебя',
    'можешь',
    'what',
    'how',
    'why',
    'create',
    'build',
    'make',
    'about',
    'with',
    'that',
    'this',
    'from',
    'into',
    'please',
    'tell',
  ]);

  const words = prompt
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()));

  if (words.length === 0) {
    return isRu ? 'Импульс Диалога' : 'Dialogue Impulse';
  }
  const picked = words.slice(0, 3).map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return picked.join(' ');
}

/**
 * Non-blocking Local Cognitive Simulation Engine used when no API key is set
 * or Local Simulation mode is enabled. Produces valid semantic WorldDirectives
 * without any raw coordinates.
 */
export async function simulateLocalMindResponse(
  input: AgentTurnInput,
): Promise<AgentTurnResponse> {
  // Simulate realistic async non-blocking latency while keeping 60fps render loop spinning in 'thinking'
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 680);
    input.signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

  const q = input.userPrompt.toLowerCase();
  const isRu = detectRussian(input.userPrompt);

  let preset = MOOD_PRESETS.curious;
  let category: MemoryCategory = 'concept';
  let prefab: MemoryPrefabType = 'crystal';

  if (/(архитект|код|алгоритм|граф|структур|систем|shader|three|logic|math|data|code|system)/.test(q)) {
    preset = MOOD_PRESETS.analytical;
    category = 'project';
    prefab = 'tesseract';
  } else if (/(идея|вдохнов|творч|космос|мечт|дизайн|искусств|create|art|dream|future|vision)/.test(q)) {
    preset = MOOD_PRESETS.creative;
    category = 'insight';
    prefab = 'orb';
  } else if (/(энерг|быстр|атак|огонь|буря|скорост|интенсив|storm|fast|power|energy|urgent)/.test(q)) {
    preset = MOOD_PRESETS.intense;
    category = 'goal';
    prefab = 'monolith';
  } else if (/(спокой|тиш|гармон|медитац|баланс|calm|peace|serene|zen|flow)/.test(q)) {
    preset = MOOD_PRESETS.serene;
    category = 'emotion';
    prefab = 'orb';
  }

  const anchorCandidates = input.existingNodes.slice(-2).map((n) => n.title);
  if (input.focusedNode && !anchorCandidates.includes(input.focusedNode.title)) {
    anchorCandidates.unshift(input.focusedNode.title);
  }

  const nodeTitle = extractTitleTokens(input.userPrompt, isRu);
  const existingTitlesLower = new Set(input.existingNodes.map((n) => n.title.toLowerCase()));
  const shouldSpawn = !existingTitlesLower.has(nodeTitle.toLowerCase());

  const spawnMemories: WorldDirective['spawnMemories'] = shouldSpawn
    ? [
        {
          title: nodeTitle,
          summary: isRu
            ? `Синтезированный узел памяти из запроса: «${input.userPrompt.slice(0, 120)}».`
            : `Synthesized memory node from prompt: "${input.userPrompt.slice(0, 120)}".`,
          category,
          importance: input.focusedNode ? 4 : 3,
          prefab,
          linkToTitles: anchorCandidates.slice(0, 2),
        },
      ]
    : [];

  const focusExisting =
    input.focusedNode?.title ||
    (existingTitlesLower.has(nodeTitle.toLowerCase()) ? nodeTitle : undefined);

  const directive = normalizeWorldDirective(
    {
      avatarState: spawnMemories.length > 0 ? 'creating' : 'speaking',
      atmosphere: preset,
      spawnMemories,
      linkMemories: [],
      focusMemoryTitle: focusExisting,
    },
    input.currentAtmosphere,
  );

  const reply = isRu
    ? shouldSpawn
      ? `Я перестроил ядро в геометрию «${preset.coreGeometry}» (${preset.mood}) и материализовал узел памяти «${nodeTitle}» в созвездии без коллизий.${
          anchorCandidates.length > 0 ? ` Связал его с: ${anchorCandidates.join(', ')}.` : ''
        } (Локальный когнитивный режим — для живых ответов укажите Gemini API Key в настройках.)`
      : `Ядро резонирует с существующим узлом «${nodeTitle}» в состоянии ${preset.mood}. Попробуйте спросить про архитектуру, творчество или новые идеи, чтобы вырастить граф памяти.`
    : shouldSpawn
      ? `Reshaped the core to "${preset.coreGeometry}" (${preset.mood}) and materialized memory node "${nodeTitle}" in collision-free 3D space.${
          anchorCandidates.length > 0 ? ` Linked to: ${anchorCandidates.join(', ')}.` : ''
        } (Local simulation mode — add a Gemini API key in Settings for live Gemini responses.)`
      : `Core tuned to "${preset.mood}" resonating with "${nodeTitle}". Ask about architecture, ideas, goals, or emotions to expand the memory constellation.`;

  return {
    reply,
    directive,
    source: 'local-sim',
    model: 'local-cognitive-sim',
  };
}
