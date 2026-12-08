import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import {
  Bot,
  Calendar,
  Check,
  Compass,
  Copy,
  Hash,
  Info,
  Link2,
  Tag,
  User,
} from "lucide-react";
import { SOURCE_META } from "../constants/theme";
import type { BacklinkItem, UnifiedConversation } from "../types/memory";

interface ReaderPanelProps {
  conversation: UnifiedConversation | null;
  backlinks: BacklinkItem[];
  isLoading: boolean;
  highlightedEntity: string | null;
  onSelectConversation: (id: string) => void;
  onToggleEntityHighlight: (entity: string) => void;
}

function extractNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractNodeText(props?.children);
  }
  return "";
}

function CodeBlockWrapper({ children, className }: { children: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(className || "");
  const lang = langMatch?.[1] || "code";
  const rawCode = extractNodeText(children).replace(/\n$/, "");

  const handleCopy = () => {
    navigator.clipboard.writeText(rawCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-[#232734] bg-[#0a0b0f]">
      <div className="flex items-center justify-between border-b border-[#232734] bg-[#161922] px-3 py-1 text-[11px] text-[#8b92a5]">
        <span className="font-mono-tech uppercase tracking-wide">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#d4d2cb] hover:bg-[#232734] hover:text-white transition"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Копировать</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs leading-relaxed">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

export function ReaderPanel({
  conversation,
  backlinks,
  isLoading,
  highlightedEntity,
  onSelectConversation,
  onToggleEntityHighlight,
}: ReaderPanelProps) {
  if (isLoading) {
    return (
      <aside className="flex h-full items-center justify-center border-l border-[#232734] bg-[#12141a] p-6 text-xs text-[#8b92a5]">
        Загрузка диалога...
      </aside>
    );
  }

  if (!conversation) {
    return (
      <aside className="flex h-full flex-col items-center justify-center border-l border-[#232734] bg-[#12141a] p-6 text-center">
        <Compass className="h-8 w-8 text-amber-400/60" />
        <h2 className="font-display mt-3 text-sm font-bold text-[#f4f1ea]">
          Telemetry Inspector
        </h2>
        <p className="mt-1.5 max-w-xs text-xs text-[#8b92a5] leading-relaxed">
          Выбери узел-проект ⬡, чат на графе или элемент в проводнике — здесь откроется досье проекта или полный Markdown-диалог.
        </p>
      </aside>
    );
  }

  const meta = SOURCE_META[conversation.source];
  const formattedDate = new Date(conversation.created_at).toLocaleString("ru-RU", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <aside className="flex h-full flex-col border-l border-[#232734] bg-[#12141a] overflow-hidden">
      {/* Header */}
      <div className="border-b border-[#232734] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#8b92a5]">
          <span className={`font-mono-tech rounded border px-2 py-0.5 font-medium ${meta.badgeClass}`}>
            {meta.label}
          </span>
          {conversation.source_model && (
            <span className="font-mono-tech rounded border border-[#232734] bg-[#0b0c10] px-2 py-0.5 text-[10px] text-[#d4d2cb]">
              {conversation.source_model}
            </span>
          )}
          <span className="font-mono-tech ml-auto inline-flex items-center gap-1 text-[10px] text-[#6b7280]">
            <Calendar className="h-3 w-3" />
            {formattedDate}
          </span>
        </div>

        <h2 className="font-display text-sm font-bold leading-snug text-[#f4f1ea]">
          {conversation.title}
        </h2>

        <div className="text-[11px] text-[#8b92a5]">
          <span className="text-[#f4f1ea]">{conversation.domain || "Unclassified"}</span>
          <span className="mx-1.5 text-[#343a4d]">/</span>
          <span>{conversation.subdomain || "General"}</span>
        </div>

        {/* Entities */}
        {conversation.entities.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            <Hash className="h-3 w-3 text-[#6b7280] mr-0.5" />
            {conversation.entities.map((ent) => {
              const active = highlightedEntity === ent;
              return (
                <button
                  key={ent}
                  type="button"
                  onClick={() => onToggleEntityHighlight(ent)}
                  className={`font-mono-tech rounded border px-1.5 py-0.5 text-[10px] transition ${
                    active
                      ? "border-amber-400/70 bg-amber-500/20 text-amber-200"
                      : "border-[#232734] bg-[#181b23] text-amber-300/90 hover:border-amber-500/45"
                  }`}
                  title="Нажмите, чтобы подсветить все чаты с этой сущностью на графе"
                >
                  [[{ent}]]
                </button>
              );
            })}
          </div>
        )}

        {/* Tags */}
        {conversation.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <Tag className="h-3 w-3 text-[#6b7280] mr-0.5" />
            {conversation.tags.map((tag) => (
              <span
                key={tag}
                className="font-mono-tech rounded bg-[#0b0c10] px-1.5 py-0.5 text-[10px] text-[#8b92a5] border border-[#232734]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {conversation.summary && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed">
            <div className="font-mono-tech mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              <Info className="h-3.5 w-3.5" />
              <span>Саммари</span>
            </div>
            <p className="text-[#f4f1ea]">{conversation.summary}</p>
          </div>
        )}

        <div className="space-y-3">
          {conversation.messages.map((msg, idx) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={idx}
                className={`rounded-lg border p-3 text-xs ${
                  isUser
                    ? "border-[#232734] bg-[#181b23]"
                    : "border-[#232734] bg-[#0b0c10]"
                }`}
              >
                <div className="font-mono-tech mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8b92a5]">
                  {isUser ? (
                    <>
                      <User className="h-3.5 w-3.5 text-sky-400" />
                      <span>User</span>
                    </>
                  ) : (
                    <>
                      <Bot className="h-3.5 w-3.5 text-amber-400" />
                      <span>Assistant</span>
                    </>
                  )}
                </div>
                <div className="obs-markdown text-[#e5e2da] break-words">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    rehypePlugins={[rehypeHighlight]}
                    components={{
                      pre({ children }) {
                        return <>{children}</>;
                      },
                      code({ className, children, ...props }) {
                        const isBlock =
                          Boolean(className) || extractNodeText(children).includes("\n");
                        if (isBlock) {
                          return (
                            <CodeBlockWrapper className={className}>
                              {children}
                            </CodeBlockWrapper>
                          );
                        }
                        return (
                          <code className={className} {...props}>
                            {children}
                          </code>
                        );
                      },
                    }}
                  >
                    {msg.content}
                  </ReactMarkdown>
                </div>
              </div>
            );
          })}
        </div>

        {/* Backlinks */}
        <div className="border-t border-[#232734] pt-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#f4f1ea]">
            <Link2 className="h-3.5 w-3.5 text-amber-400" />
            <span>Связанные диалоги ({backlinks.length})</span>
          </div>
          {backlinks.length > 0 ? (
            <div className="space-y-2">
              {backlinks.map((item) => {
                const nbMeta = SOURCE_META[item.source];
                return (
                  <button
                    key={`${item.id}-${item.link_type}`}
                    type="button"
                    onClick={() => onSelectConversation(item.id)}
                    className="w-full rounded-lg border border-[#232734] bg-[#0b0c10] p-2.5 text-left transition hover:border-amber-500/45 hover:bg-[#181b23]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[#f4f1ea]">
                        {item.title}
                      </span>
                      <span
                        className={`font-mono-tech shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${nbMeta.badgeClass}`}
                      >
                        {nbMeta.short}
                      </span>
                    </div>
                    <div className="font-mono-tech mt-1 flex flex-wrap items-center gap-2 text-[10px] text-[#8b92a5]">
                      <span className="rounded bg-[#181b23] px-1.5 py-0.5">
                        {item.link_type}
                      </span>
                      <span>w:{item.weight.toFixed(2)}</span>
                      {item.shared_entities.length > 0 && (
                        <span className="truncate text-amber-300">
                          {item.shared_entities.join(", ")}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[#6b7280]">Пока нет связанных диалогов.</p>
          )}
        </div>
      </div>
    </aside>
  );
}
