import React, { useRef, useState } from 'react';
import {
  AVAILABLE_GEMINI_MODELS,
  type GeminiConfig,
  type MemoryNode,
} from '../types/world';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: GeminiConfig;
  onSaveConfig: (next: GeminiConfig) => void;
  nodes: readonly MemoryNode[];
  onFocusNode: (nodeId: string) => void;
  onExportWorld: () => void;
  onImportWorldFile: (file: File) => Promise<void>;
  onResetWorld: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  config,
  onSaveConfig,
  nodes,
  onFocusNode,
  onExportWorld,
  onImportWorldFile,
  onResetWorld,
}) => {
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [model, setModel] = useState(config.model);
  const [useLocalSimulation, setUseLocalSimulation] = useState(config.useLocalSimulation);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleSave = () => {
    onSaveConfig({
      apiKey: apiKey.trim(),
      model,
      useLocalSimulation,
    });
    setStatusMessage('Конфигурация сохранена.');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportWorldFile(file);
      setStatusMessage(`Мир загружен из ${file.name}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Ошибка импорта JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="hud-interactive"
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(2, 4, 10, 0.65)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        zIndex: 40,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="glass-panel hud-scroll"
        data-testid="settings-modal"
        style={{
          width: 'min(620px, 100%)',
          maxHeight: '86vh',
          overflowY: 'auto',
          borderRadius: 16,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>Настройки Gemini API и Мира</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
              Structured Output (@google/genai) · IndexedDB &amp; JSON Snapshot
            </p>
          </div>
          <button type="button" className="hud-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>

        {/* Gemini Connection */}
        <section
          style={{
            padding: 14,
            borderRadius: 12,
            background: 'rgba(4, 8, 18, 0.55)',
            border: '1px solid var(--hud-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>Подключение к Gemini API</div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <span style={{ color: 'var(--text-secondary)' }}>Gemini API Key (сохраняется локально в браузере)</span>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza..."
              style={{
                background: 'rgba(8, 13, 26, 0.9)',
                border: '1px solid var(--hud-border)',
                borderRadius: 8,
                padding: '8px 10px',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <span style={{ color: 'var(--text-secondary)' }}>Модель (актуальное семейство Gemini)</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              style={{
                background: 'rgba(8, 13, 26, 0.9)',
                border: '1px solid var(--hud-border)',
                borderRadius: 8,
                padding: '8px 10px',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
              }}
            >
              {AVAILABLE_GEMINI_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={useLocalSimulation}
              onChange={(e) => setUseLocalSimulation(e.target.checked)}
            />
            <span>Использовать локальный когнитивный симулятор (без сетевых вызовов)</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="hud-btn hud-btn--accent" onClick={handleSave}>
              Применить настройки
            </button>
          </div>
        </section>

        {/* Persistence: Export / Import / Reset */}
        <section
          style={{
            padding: 14,
            borderRadius: 12,
            background: 'rgba(4, 8, 18, 0.55)',
            border: '1px solid var(--hud-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>Хранилище мира (IndexedDB + JSON)</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="hud-btn" onClick={onExportWorld}>
              Экспорт мира (.json)
            </button>
            <button
              type="button"
              className="hud-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              Импорт мира (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="hud-btn hud-btn--danger"
              onClick={() => {
                onResetWorld();
                setStatusMessage('Мир сброшен к стартовому графу.');
              }}
            >
              Сбросить мир
            </button>
          </div>
        </section>

        {/* Spatial Graph Quick Navigator */}
        <section
          style={{
            padding: 14,
            borderRadius: 12,
            background: 'rgba(4, 8, 18, 0.55)',
            border: '1px solid var(--hud-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            Узлы графа памяти ({nodes.length})
          </div>
          <div
            className="hud-scroll"
            style={{ maxHeight: 170, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            {nodes.map((node) => (
              <div
                key={node.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  borderRadius: 8,
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid rgba(148, 197, 255, 0.1)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      background: node.colorHex,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {node.title}
                  </span>
                </div>
                <button
                  type="button"
                  className="hud-btn"
                  style={{ fontSize: 11, padding: '3px 8px' }}
                  onClick={() => {
                    onFocusNode(node.id);
                    onClose();
                  }}
                >
                  Перелететь
                </button>
              </div>
            ))}
          </div>
        </section>

        {statusMessage && (
          <div className="mono" style={{ fontSize: 11, color: '#6ee7b7' }}>
            {statusMessage}
          </div>
        )}
      </div>
    </div>
  );
};
