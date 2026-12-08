import React, { useState } from 'react';
import type {
  AtmosphereState,
  AvatarState,
  ControlMode,
  EngineTelemetry,
  GeminiConfig,
  MemoryNode,
} from '../types/world';

interface HudOverlayProps {
  mode: ControlMode;
  pointerLocked: boolean;
  avatarState: AvatarState;
  atmosphere: AtmosphereState;
  telemetry: EngineTelemetry;
  nodeCount: number;
  edgeCount: number;
  targetedNode: MemoryNode | null;
  coreHovered: boolean;
  config: GeminiConfig;
  onToggleMode: () => void;
  onOpenSettings: () => void;
  onFlyToCore: () => void;
}

const STATE_COLOR: Record<AvatarState, string> = {
  idle: '#38bdf8',
  thinking: '#f59e0b',
  speaking: '#34d399',
  creating: '#c084fc',
};

export const HudOverlay: React.FC<HudOverlayProps> = ({
  mode,
  pointerLocked,
  avatarState,
  atmosphere,
  telemetry,
  nodeCount,
  edgeCount,
  targetedNode,
  coreHovered,
  config,
  onToggleMode,
  onOpenSettings,
  onFlyToCore,
}) => {
  const [showTelemetry, setShowTelemetry] = useState(false);

  const stateColor = STATE_COLOR[avatarState];
  const isLiveGemini = !config.useLocalSimulation && config.apiKey.trim().length > 0;
  const targetLocked = Boolean(targetedNode || coreHovered);

  return (
    <>
      {/* Top-Left Status Cluster */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          left: 16,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          className="glass-panel hud-interactive"
          style={{
            borderRadius: 10,
            padding: '6px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span
            className={avatarState === 'thinking' || avatarState === 'creating' ? 'state-dot-pulse' : undefined}
            style={{
              width: 8,
              height: 8,
              borderRadius: 999,
              background: stateColor,
              boxShadow: `0 0 10px ${stateColor}`,
            }}
          />
          <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
            {avatarState.toUpperCase()}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>·</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {atmosphere.mood.toUpperCase()} · {atmosphere.coreGeometry.toUpperCase()}
          </span>
        </div>

        <button
          type="button"
          className="hud-btn hud-interactive"
          onClick={onOpenSettings}
          title="Настроить Gemini API или режим симуляции"
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 999,
              background: isLiveGemini ? '#34d399' : '#38bdf8',
            }}
          />
          <span className="mono" style={{ fontSize: 11 }}>
            {isLiveGemini ? `GEMINI (${config.model})` : 'LOCAL MIND SIM'}
          </span>
        </button>

        {mode === 'explore' && (
          <div
            className="glass-panel mono"
            style={{
              borderRadius: 8,
              padding: '5px 10px',
              fontSize: 10,
              color: pointerLocked ? '#6ee7b7' : 'var(--text-secondary)',
            }}
          >
            {pointerLocked ? 'POINTER LOCK ACTIVE' : 'CLICK SCENE TO LOCK · DRAG TO LOOK'}
          </div>
        )}
      </div>

      {/* Top-Right Action Cluster */}
      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <button
          type="button"
          className="hud-btn hud-interactive"
          onClick={() => setShowTelemetry((v) => !v)}
          title="WebGL GPU & Memory Telemetry"
        >
          <span className="mono" style={{ fontSize: 11 }}>
            {telemetry.fps} FPS · {nodeCount} NODES · {edgeCount} SYN
          </span>
        </button>

        <button
          type="button"
          className="hud-btn hud-interactive"
          onClick={onFlyToCore}
          title="Вернуться камерой к центральному ядру"
        >
          К ядру
        </button>

        <button
          type="button"
          className="hud-btn hud-interactive"
          onClick={onOpenSettings}
        >
          Мир / API
        </button>

        <button
          type="button"
          data-testid="toggle-dialogue-btn"
          className="hud-btn hud-btn--accent hud-interactive"
          onClick={onToggleMode}
        >
          {mode === 'explore' ? '[Tab] Диалог' : '[Tab] Полёт'}
        </button>
      </div>

      {/* Expandable GPU Telemetry Pill */}
      {showTelemetry && (
        <div
          className="glass-panel mono hud-interactive"
          style={{
            position: 'absolute',
            top: 56,
            right: 16,
            borderRadius: 10,
            padding: '10px 14px',
            fontSize: 11,
            color: 'var(--text-secondary)',
            display: 'grid',
            gridTemplateColumns: 'auto auto',
            gap: '4px 16px',
          }}
        >
          <span>GPU Particles</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.particleCount.toLocaleString()}
          </span>
          <span>Draw Calls</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.drawCalls}
          </span>
          <span>Triangles</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.triangles.toLocaleString()}
          </span>
          <span>Geometries (VRAM)</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.geometries}
          </span>
          <span>Textures (VRAM)</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.textures}
          </span>
          <span>Camera XYZ</span>
          <span style={{ color: 'var(--text-primary)', textAlign: 'right' }}>
            {telemetry.cameraPosition.map((v) => v.toFixed(1)).join(', ')}
          </span>
        </div>
      )}

      {/* Center Reticle in Explore Mode */}
      {mode === 'explore' && (
        <div className={`reticle ${targetLocked ? 'reticle--locked' : ''}`}>
          <div className="reticle-core-dot" />
        </div>
      )}

      {/* Bottom-Left Controls Hint in Explore Mode */}
      {mode === 'explore' && (
        <div
          className="glass-panel mono"
          style={{
            position: 'absolute',
            bottom: 16,
            left: 16,
            borderRadius: 10,
            padding: '6px 12px',
            fontSize: 10,
            color: 'var(--text-secondary)',
            display: 'flex',
            gap: 10,
          }}
        >
          <span>WASD Движение</span>
          <span>Space/C Вертикаль</span>
          <span>Shift Ускорение</span>
          <span>Enter/Tab Диалог</span>
        </div>
      )}
    </>
  );
};
