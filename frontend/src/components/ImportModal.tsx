import { useState, type DragEvent } from "react";
import { FileUp, Upload, X } from "lucide-react";
import type { ImportRunResult } from "../types/memory";

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploaded: (result: ImportRunResult) => void;
}

export function ImportModal({ isOpen, onClose, onUploaded }: ImportModalProps) {
  const [sourceHint, setSourceHint] = useState("auto");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const uploadFile = async (file: File) => {
    setIsUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("source", sourceHint);

      const resp = await fetch("/api/import/upload", {
        method: "POST",
        body: formData,
      });
      if (!resp.ok) {
        const detail = await resp.json().catch(() => ({}));
        throw new Error(detail.detail || `Ошибка загрузки (${resp.status})`);
      }
      const result = (await resp.json()) as ImportRunResult;
      onUploaded(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить файл");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void uploadFile(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-xl border border-[#232734] bg-[#12141a] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-display flex items-center gap-2 text-sm font-bold text-[#f4f1ea]">
            <FileUp className="h-4 w-4 text-amber-400" />
            <span>Импорт истории чатов</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#8b92a5] hover:bg-[#181b23] hover:text-[#f4f1ea]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 block text-[#8b92a5]">Источник (формат)</span>
            <select
              value={sourceHint}
              onChange={(e) => setSourceHint(e.target.value)}
              className="w-full rounded-md border border-[#232734] bg-[#0b0c10] px-2.5 py-1.5 text-[#f4f1ea] outline-none focus:border-amber-500"
            >
              <option value="auto">Автоопределение (Auto)</option>
              <option value="chatgpt">ChatGPT (conversations.json)</option>
              <option value="claude">Claude (conversations.json)</option>
              <option value="gemini">Gemini (Takeout / JSON)</option>
              <option value="codex">Codex (.jsonl)</option>
              <option value="agent">Local Agent (.jsonl / .md)</option>
            </select>
          </label>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition ${
              isDragging
                ? "border-amber-400 bg-amber-500/10"
                : "border-[#232734] bg-[#0b0c10]"
            }`}
          >
            <Upload className="h-7 w-7 text-[#8b92a5]" />
            <p className="mt-2 text-[#d4d2cb]">
              Перетащите <code className="text-amber-300">.json</code>,{" "}
              <code className="text-amber-300">.jsonl</code>,{" "}
              <code className="text-amber-300">.md</code> или{" "}
              <code className="text-amber-300">.zip</code>
            </p>
            <label className="mt-3 cursor-pointer rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-[#0b0c10] hover:bg-amber-400 transition">
              <span>{isUploading ? "Загрузка..." : "Выбрать файл"}</span>
              <input
                type="file"
                accept=".json,.jsonl,.md,.zip"
                disabled={isUploading}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                }}
              />
            </label>
          </div>

          {error && (
            <p className="rounded border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
