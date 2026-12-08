import React from 'react';
import type { MemoryEdge, MemoryNode } from '../types/world';

interface MemoryInspectorProps {
  node: MemoryNode | null;
  coreHovered: boolean;
  edges: readonly MemoryEdge[];
  allNodes: readonly MemoryNode[];
  onRecallNode: (node: MemoryNode) => void;
  onFocusNode: (nodeId: string) => void;
  onEnterDialogue: () => void;
}

export const MemoryInspector: React.FC<MemoryInspectorProps> = ({
  node,
  coreHovered,
  edges,
  allNodes,
  onRecallNode,
  onFocusNode,
  onEnterDialogue,
}) => {
  if (!node && !coreHovered) return null;

  if (!node && coreHovered) {
    return (
      <div
        className="glass-panel hud-interactive"
        style={{
          position: 'absolute',
          bottom: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          borderRadius: 12,
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          maxWidth: 480,
        }}
      >
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            background: '#38bdf8',
            boxShadow: '0 0 12px #38bdf8',
          }}
        />
        <div style={{ fontSize: 13 }}>
          <div style={{ fontWeight: 600, letterSpacing: '0.02em' }}>GEMINI CONSCIOUSNESS CORE</div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
            [Enter / Tab] Диалог · [F] Орбита вокруг ядра
          </div>
        </div>
        <button type="button" className="hud-btn hud-btn--accent" onClick={onEnterDialogue}>
          Открыть диалог
        </button>
      </div>
    );
  }

  if (!node) return null;

  const nodeById = new Map(allNodes.map((n) => [n.id, n]));
  const related = edges
    .filter((e) => e.fromId === node.id || e.toId === node.id)
    .map((e) => {
      const otherId = e.fromId === node.id ? e.toId : e.fromId;
      return {
        edge: e,
        other: nodeById.get(otherId),
      };
    })
    .filter((item): item is { edge: MemoryEdge; other: MemoryNode } => Boolean(item.other));

  return (
    <div
      className="glass-panel hud-interactive"
      style={{
        position: 'absolute',
        bottom: 24,
        left: '50%',
        transform: 'translateX(-50%)',
        borderRadius: 14,
        padding: '14px 18px',
        width: 'min(520px, calc(100vw - 32px))',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: 999,
              background: node.colorHex,
              boxShadow: `0 0 10px ${node.colorHex}`,
              flexShrink: 0,
            }}
          />
          <span style={{ fontWeight: 600, fontSize: 15 }}>{node.title}</span>
        </div>
        <div className="mono" style={{ display: 'flex', gap: 6, fontSize: 10 }}>
          <span
            style={{
              padding: '2px 7px',
              borderRadius: 999,
              border: `1px solid ${node.colorHex}55`,
              color: node.colorHex,
              textTransform: 'uppercase',
            }}
          >
            {node.category}
          </span>
          <span
            style={{
              padding: '2px 7px',
              borderRadius: 999,
              border: '1px solid var(--hud-border)',
              color: 'var(--text-secondary)',
            }}
          >
            {node.prefab.toUpperCase()} · L{node.importance}
          </span>
        </div>
      </div>

      <p
        style={{
          margin: '8px 0 10px',
          fontSize: 13,
          lineHeight: 1.45,
          color: 'var(--text-secondary)',
        }}
      >
        {node.summary}
      </p>

      {related.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {related.slice(0, 4).map(({ edge, other }) => (
            <button
              key={edge.id}
              type="button"
              className="hud-btn"
              style={{ fontSize: 11, padding: '3px 8px' }}
              onClick={() => onFocusNode(other.id)}
              title={`Перелететь к «${other.title}» (${edge.relation})`}
            >
              <span style={{ color: 'var(--text-muted)' }}>{edge.relation}</span>
              <span>{other.title}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          XYZ [{node.position.map((v) => v.toFixed(1)).join(', ')}]
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="hud-btn"
            onClick={() => onFocusNode(node.id)}
          >
            [F] Подлететь
          </button>
          <button
            type="button"
            className="hud-btn hud-btn--accent"
            onClick={() => onRecallNode(node)}
          >
            [E] В контекст диалога
          </button>
        </div>
      </div>
    </div>
  );
};
