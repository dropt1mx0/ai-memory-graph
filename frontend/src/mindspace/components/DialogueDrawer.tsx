import React, { useEffect, useRef } from 'react';
import type { AvatarState, ChatMessage, MemoryNode } from '../types/world';

interface DialogueDrawerProps {
  open: boolean;
  messages: readonly ChatMessage[];
  inputValue: string;
  onInputChange: (val: string) => void;
  onSubmit: () => void;
  onAbortThinking: () => void;
  onCloseToExplore: () => void;
  avatarState: AvatarState;
  recalledNode: MemoryNode | null;
  onClearRecalledNode: () => void;
  errorBanner: string | null;
  onDismissError: () => void;
}

const STARTER_PROMPTS = [
  'Создай новый узел о квантовой архитектуре графа памяти',
  'Переключи атмосферу в вдохновлённый творческий режим',
  'Свяжи Поток Мыслей GLSL с Пространственным Графом',
];

export const DialogueDrawer: React.FC<DialogueDrawerProps> = ({
  open,
  messages,
  inputValue,
  onInputChange,
  onSubmit,
  onAbortThinking,
  onCloseToExplore,
  avatarState,
  recalledNode,
  onClearRecalledNode,
  errorBanner,
  onDismissError,
}) => {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  if (!open) return null;

  const isThinking = avatarState === 'thinking';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isThinking && inputValue.trim().length > 0) {
        onSubmit();
      }
    }
  };

  return (
    <div
      className="glass-panel hud-interactive"
      data-testid="dialogue-drawer"
      style={{
        position: 'absolute',
        bottom: 20,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(680px, calc(100vw - 28px))',
        maxHeight: '44vh',
        borderRadius: 16,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        borderColor: 'rgba(56, 189, 248, 0.28)',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          borderBottom: '1px solid var(--hud-border)',
          background: 'rgba(6, 10, 22, 0.65)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            className={isThinking ? 'state-dot-pulse' : undefined}
            style={{
              width: 8,
              height: 8,
              borderRadius: 999,
              background: isThinking ? '#f59e0b' : '#38bdf8',
              boxShadow: isThinking ? '0 0 10px #f59e0b' : '0 0 10px #38bdf8',
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: '0.03em' }}>
            ДИАЛОГ С СОЗНАНИЕМ GEMINI
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {isThinking ? 'SYNTHESIZING DIRECTIVE...' : 'READY'}
          </span>
        </div>

        <button type="button" className="hud-btn" onClick={onCloseToExplore}>
          [Tab / Esc] Полёт
        </button>
      </div>

      {/* Error banner if API failed */}
      {errorBanner && (
        <div
          style={{
            padding: '8px 14px',
            background: 'rgba(159, 18, 57, 0.35)',
            borderBottom: '1px solid rgba(251, 113, 133, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 12,
            color: '#fecdd3',
          }}
        >
          <span>{errorBanner}</span>
          <button
            type="button"
            className="hud-btn hud-btn--danger"
            style={{ padding: '2px 8px', fontSize: 11 }}
            onClick={onDismissError}
          >
            Скрыть
          </button>
        </div>
      )}

      {/* Message stream */}
      <div
        ref={scrollRef}
        className="hud-scroll"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '12px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          userSelect: 'text',
        }}
      >
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              style={{
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: '88%',
                padding: '9px 13px',
                borderRadius: 12,
                background: isUser
                  ? 'rgba(14, 116, 144, 0.32)'
                  : 'rgba(15, 23, 42, 0.72)',
                border: isUser
                  ? '1px solid rgba(56, 189, 248, 0.36)'
                  : '1px solid var(--hud-border)',
              }}
            >
              <div
                className="mono"
                style={{
                  fontSize: 10,
                  color: 'var(--text-muted)',
                  marginBottom: 4,
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <span>{isUser ? 'OBSERVER' : msg.source === 'gemini' ? 'GEMINI LIVE' : 'MIND ENGINE'}</span>
                <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>
                {msg.text}
              </div>
              {msg.directiveSummary && msg.directiveSummary.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                  {msg.directiveSummary.map((badge, idx) => (
                    <span
                      key={idx}
                      className="mono"
                      style={{
                        fontSize: 10,
                        padding: '2px 6px',
                        borderRadius: 6,
                        background: 'rgba(56, 189, 248, 0.1)',
                        border: '1px solid rgba(56, 189, 248, 0.24)',
                        color: '#7dd3fc',
                      }}
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {isThinking && (
          <div
            className="mono"
            style={{
              alignSelf: 'flex-start',
              fontSize: 11,
              color: '#fbbf24',
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px dashed rgba(245, 158, 11, 0.4)',
              background: 'rgba(245, 158, 11, 0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span>Ядро перестраивает поток мыслей...</span>
            <button
              type="button"
              className="hud-btn hud-btn--danger"
              style={{ padding: '2px 7px', fontSize: 10 }}
              onClick={onAbortThinking}
            >
              Отмена
            </button>
          </div>
        )}
      </div>

      {/* Quick prompt suggestions */}
      <div
        style={{
          padding: '6px 14px',
          display: 'flex',
          gap: 6,
          overflowX: 'auto',
          borderTop: '1px solid rgba(148, 197, 255, 0.08)',
        }}
      >
        {STARTER_PROMPTS.map((sample) => (
          <button
            key={sample}
            type="button"
            className="hud-btn"
            style={{ fontSize: 11, whiteSpace: 'nowrap', padding: '4px 9px', color: 'var(--text-secondary)' }}
            onClick={() => {
              onInputChange(sample);
              inputRef.current?.focus();
            }}
          >
            {sample}
          </button>
        ))}
      </div>

      {/* Recalled Memory Chip + Input Bar */}
      <div style={{ padding: '10px 14px 12px', borderTop: '1px solid var(--hud-border)' }}>
        {recalledNode && (
          <div
            className="mono"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 11,
              padding: '3px 9px',
              borderRadius: 8,
              marginBottom: 8,
              background: `${recalledNode.colorHex}18`,
              border: `1px solid ${recalledNode.colorHex}55`,
              color: recalledNode.colorHex,
            }}
          >
            <span>Фокус на узле: «{recalledNode.title}»</span>
            <button
              type="button"
              onClick={onClearRecalledNode}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                fontSize: 12,
                padding: 0,
              }}
              aria-label="Убрать узел из контекста"
            >
              ×
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <textarea
            ref={inputRef}
            data-testid="dialogue-input"
            value={inputValue}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={2}
            placeholder="Напишите запрос агенту (Enter — отправить, Shift+Enter — перенос, Tab — вернуться в 3D полёт)..."
            style={{
              flex: 1,
              resize: 'none',
              background: 'rgba(4, 8, 18, 0.86)',
              border: '1px solid var(--hud-border)',
              borderRadius: 10,
              padding: '9px 12px',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
              fontSize: 13,
              outline: 'none',
            }}
          />
          <button
            type="button"
            data-testid="dialogue-submit"
            disabled={isThinking || inputValue.trim().length === 0}
            className="hud-btn hud-btn--accent"
            style={{
              height: 44,
              padding: '0 16px',
              opacity: isThinking || inputValue.trim().length === 0 ? 0.5 : 1,
            }}
            onClick={onSubmit}
          >
            {isThinking ? 'Обработка...' : 'Отправить'}
          </button>
        </div>
      </div>
    </div>
  );
};
