import {
  DEFAULT_ATMOSPHERE,
  DEFAULT_GEMINI_MODEL,
  type ChatMessage,
  type GeminiConfig,
  type MemoryEdge,
  type MemoryNode,
  type Vec3Tuple,
  type WorldSnapshot,
} from '../types/world';
import {
  categoryToColor,
  categoryToDefaultPrefab,
  normalizeAtmosphere,
} from '../protocols/worldDirectiveSchema';
import { computeFibonacciPosition, relaxMemoryGraphLayout } from '../spatial/memoryLayout';

const DB_NAME = 'gemini-mindspace-db';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';
const ACTIVE_WORLD_KEY = 'active-world-v1';
const FALLBACK_STORAGE_KEY = 'gemini-mindspace-world-fallback-v1';
const CONFIG_STORAGE_KEY = 'gemini-mindspace-config-v1';

export function createSeedWorldSnapshot(): WorldSnapshot {
  const now = Date.now();
  const seedRawNodes: Array<{
    id: string;
    title: string;
    summary: string;
    category: MemoryNode['category'];
    importance: number;
    prefab: MemoryNode['prefab'];
  }> = [
    {
      id: 'mem-seed-core-identity',
      title: 'Ядро Сознания',
      summary: 'Центральная точка синтеза диалога, визуального состояния и пространственной памяти.',
      category: 'concept',
      importance: 5,
      prefab: 'crystal',
    },
    {
      id: 'mem-seed-spatial-graph',
      title: 'Пространственный Граф',
      summary: 'Узлы памяти распределяются по спирали Фибоначчи с детерминированной защитой от коллизий.',
      category: 'project',
      importance: 4,
      prefab: 'tesseract',
    },
    {
      id: 'mem-seed-shader-flow',
      title: 'Поток Мыслей GLSL',
      summary: 'GPU-частицы и фрактальные шейдеры реагируют на семантический тон беседы в реальном времени.',
      category: 'insight',
      importance: 4,
      prefab: 'orb',
    },
  ];

  const initialNodes: MemoryNode[] = seedRawNodes.map((seed, idx) => ({
    id: seed.id,
    title: seed.title,
    summary: seed.summary,
    category: seed.category,
    importance: seed.importance,
    prefab: seed.prefab,
    position: computeFibonacciPosition(idx, seed.importance),
    createdAt: now - (3 - idx) * 1000,
    lastFocusedAt: now,
    colorHex: categoryToColor(seed.category),
  }));

  const edges: MemoryEdge[] = [
    {
      id: 'edge-seed-1',
      fromId: 'mem-seed-core-identity',
      toId: 'mem-seed-spatial-graph',
      relation: 'organizes',
      strength: 0.9,
      createdAt: now,
    },
    {
      id: 'edge-seed-2',
      fromId: 'mem-seed-core-identity',
      toId: 'mem-seed-shader-flow',
      relation: 'expresses',
      strength: 0.85,
      createdAt: now,
    },
  ];

  const nodes = relaxMemoryGraphLayout(initialNodes, edges);

  const messages: ChatMessage[] = [
    {
      id: 'msg-welcome',
      role: 'agent',
      text: 'Добро пожаловать в моё 3D-пространство сознания. Перемещайтесь на WASD, поднимайтесь Space/C, осматривайтесь мышью и нажмите Tab или Enter, чтобы начать диалог.',
      timestamp: now,
      directiveSummary: ['STATE → IDLE', 'SEED GRAPH: 3 NODES'],
      source: 'local-sim',
    },
  ];

  return {
    version: 1,
    updatedAt: now,
    atmosphere: { ...DEFAULT_ATMOSPHERE },
    avatarState: 'idle',
    nodes,
    edges,
    messages,
    cameraPose: {
      position: [0, 2.8, 12.5],
      yaw: 0,
      pitch: -0.04,
    },
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function loadWorldSnapshot(): Promise<WorldSnapshot> {
  try {
    const db = await openDatabase();
    const loaded = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_WORLD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    if (loaded) {
      return validateAndMigrateSnapshot(loaded);
    }
  } catch {
    // Fallback below
  }

  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (raw) {
      return validateAndMigrateSnapshot(JSON.parse(raw));
    }
  } catch {
    // Ignore invalid localStorage
  }

  return createSeedWorldSnapshot();
}

export async function saveWorldSnapshot(snapshot: WorldSnapshot): Promise<void> {
  const payload: WorldSnapshot = {
    ...snapshot,
    version: 1,
    updatedAt: Date.now(),
  };

  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors on fallback store
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(payload, ACTIVE_WORLD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('IndexedDB write error'));
      };
    });
  } catch {
    // localStorage fallback already persisted
  }
}

export function exportWorldToJson(snapshot: WorldSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

function isFiniteVec3(val: unknown): val is Vec3Tuple {
  return (
    Array.isArray(val) &&
    val.length === 3 &&
    val.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

export function validateAndMigrateSnapshot(raw: unknown): WorldSnapshot {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Неверный формат файла мира: ожидается JSON-объект.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(`Неподдерживаемая версия формата мира: ${String(obj.version)}`);
  }

  const atmosphere = normalizeAtmosphere(obj.atmosphere, DEFAULT_ATMOSPHERE);
  const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : [];
  const rawEdges = Array.isArray(obj.edges) ? obj.edges : [];
  const rawMessages = Array.isArray(obj.messages) ? obj.messages : [];

  const nodes: MemoryNode[] = rawNodes
    .map((item, idx): MemoryNode | null => {
      if (typeof item !== 'object' || item === null) return null;
      const n = item as Record<string, unknown>;
      const id = typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `mem-import-${idx}`;
      const title = typeof n.title === 'string' && n.title.trim() ? n.title.trim() : '';
      if (!title) return null;

      const category = (
        ['concept', 'fact', 'goal', 'insight', 'emotion', 'project'].includes(
          String(n.category),
        )
          ? n.category
          : 'concept'
      ) as MemoryNode['category'];

      const prefab = (
        ['crystal', 'orb', 'monolith', 'prism', 'tesseract'].includes(String(n.prefab))
          ? n.prefab
          : categoryToDefaultPrefab(category)
      ) as MemoryNode['prefab'];

      const importance =
        typeof n.importance === 'number' && Number.isFinite(n.importance)
          ? Math.min(5, Math.max(1, Math.round(n.importance)))
          : 3;

      const position: Vec3Tuple = isFiniteVec3(n.position)
        ? [n.position[0], n.position[1], n.position[2]]
        : computeFibonacciPosition(idx, importance);

      const colorHex =
        typeof n.colorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(n.colorHex)
          ? n.colorHex.toLowerCase()
          : categoryToColor(category);

      return {
        id,
        title,
        summary: typeof n.summary === 'string' && n.summary.trim() ? n.summary.trim() : title,
        category,
        importance,
        prefab,
        position,
        createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
        lastFocusedAt: typeof n.lastFocusedAt === 'number' ? n.lastFocusedAt : Date.now(),
        colorHex,
      };
    })
    .filter((n): n is MemoryNode => n !== null);

  const validIds = new Set(nodes.map((n) => n.id));
  const edges: MemoryEdge[] = rawEdges
    .map((item, idx): MemoryEdge | null => {
      if (typeof item !== 'object' || item === null) return null;
      const e = item as Record<string, unknown>;
      const fromId = typeof e.fromId === 'string' ? e.fromId : '';
      const toId = typeof e.toId === 'string' ? e.toId : '';
      if (!validIds.has(fromId) || !validIds.has(toId) || fromId === toId) return null;
      return {
        id: typeof e.id === 'string' && e.id.trim() ? e.id : `edge-import-${idx}`,
        fromId,
        toId,
        relation: typeof e.relation === 'string' && e.relation.trim() ? e.relation : 'relates_to',
        strength:
          typeof e.strength === 'number' && Number.isFinite(e.strength)
            ? Math.min(1, Math.max(0.1, e.strength))
            : 0.8,
        createdAt: typeof e.createdAt === 'number' ? e.createdAt : Date.now(),
      };
    })
    .filter((e): e is MemoryEdge => e !== null);

  // Re-run collision relaxation on import to guarantee zero overlaps even from external JSON
  const relaxedNodes = relaxMemoryGraphLayout(nodes, edges, new Set(), 24);

  const messages: ChatMessage[] = rawMessages
    .map((item, idx): ChatMessage | null => {
      if (typeof item !== 'object' || item === null) return null;
      const m = item as Record<string, unknown>;
      const text = typeof m.text === 'string' ? m.text.trim() : '';
      if (!text) return null;
      const role =
        m.role === 'user' || m.role === 'agent' || m.role === 'system' ? m.role : 'agent';
      return {
        id: typeof m.id === 'string' && m.id.trim() ? m.id : `msg-import-${idx}`,
        role,
        text,
        timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
        directiveSummary: Array.isArray(m.directiveSummary)
          ? m.directiveSummary.filter((s): s is string => typeof s === 'string')
          : undefined,
        source: m.source === 'gemini' || m.source === 'local-sim' ? m.source : undefined,
      };
    })
    .filter((m): m is ChatMessage => m !== null);

  let cameraPose: WorldSnapshot['cameraPose'];
  if (typeof obj.cameraPose === 'object' && obj.cameraPose !== null) {
    const cp = obj.cameraPose as Record<string, unknown>;
    if (
      isFiniteVec3(cp.position) &&
      typeof cp.yaw === 'number' &&
      Number.isFinite(cp.yaw) &&
      typeof cp.pitch === 'number' &&
      Number.isFinite(cp.pitch)
    ) {
      cameraPose = {
        position: [cp.position[0], cp.position[1], cp.position[2]],
        yaw: cp.yaw,
        pitch: Math.min(1.48, Math.max(-1.48, cp.pitch)),
      };
    }
  }

  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    atmosphere,
    avatarState: 'idle',
    nodes: relaxedNodes,
    edges,
    messages,
    cameraPose,
  };
}

export function loadGeminiConfig(): GeminiConfig {
  const envKey =
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_GEMINI_API_KEY) ||
    '';
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GeminiConfig>;
      return {
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : envKey,
        model:
          typeof parsed.model === 'string' && parsed.model.trim()
            ? parsed.model.trim()
            : DEFAULT_GEMINI_MODEL,
        useLocalSimulation: Boolean(parsed.useLocalSimulation),
      };
    }
  } catch {
    // Ignore storage error
  }
  return {
    apiKey: envKey,
    model: DEFAULT_GEMINI_MODEL,
    useLocalSimulation: !envKey,
  };
}

export function saveGeminiConfig(config: GeminiConfig): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage error
  }
}
