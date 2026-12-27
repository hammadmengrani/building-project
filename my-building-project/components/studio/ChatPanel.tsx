"use client";

import { useEffect, useRef } from "react";
import { Image as ImageIcon, Send, Upload, X } from "lucide-react";
import type {
  Brief,
  ChatMessage,
  Scene,
  UploadImage,
} from "@/lib/studio/types";
import BriefReview from "./BriefReview";
import ClarificationCard from "./ClarificationCard";
import DesignExplanation from "./DesignExplanation";
import LayoutSuggestions from "./LayoutSuggestions";

type Props = {
  messages: ChatMessage[];
  busy: boolean;
  upload: UploadImage | null;
  uploadNote: string;
  draft: string;
  setDraft: (value: string) => void;
  placeholder: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onAttach: (file: File) => void;
  onRemoveUpload: () => void;
  onSubmit: (text: string) => void;
  onConfirm: (brief: Brief, previous: Scene | null) => void;
  onFloorMap: (brief: Brief, previous: Scene | null) => void;
  onEditBrief: (prompt: string) => void;
  onOptionA: () => void;
  onPrompt: (prompt: string) => void;
  onCustomSuggestion: () => void;
  onClarify: (
    messageId: number,
    answers: Record<string, string>,
    summary: string,
  ) => void;
};

export default function ChatPanel({
  messages,
  busy,
  upload,
  uploadNote,
  draft,
  setDraft,
  placeholder,
  textareaRef,
  onAttach,
  onRemoveUpload,
  onSubmit,
  onConfirm,
  onFloorMap,
  onEditBrief,
  onOptionA,
  onPrompt,
  onCustomSuggestion,
  onClarify,
}: Props) {
  const logRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const submit = () => {
    if (busy || !draft.trim() || upload) {
      if (upload && !busy) onSubmit(draft.trim());
      return;
    }
    onSubmit(draft.trim());
  };

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden border-r border-line bg-panel px-5 pb-4 pt-5 max-[1150px]:px-3">
      <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[1.2px] text-ink/85">
        <span>Design Chat</span>
        <span className="text-[10px] tracking-[0.5px] text-muted">
          AI Architect
        </span>
      </div>

      <div
        ref={logRef}
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-4 pr-1"
      >
        {messages.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-raised/40 p-4">
            <p className="mb-1.5 text-[14px] font-semibold text-ink">
              Apni requirements likhein.
            </p>
            <p className="text-[13px] leading-relaxed text-ink/70">
              Main brief samajh kar summary dunga. Aap confirm karenge to design
              build hogi. Us ke baad changes bhi chat se ho sakte hain.
            </p>
          </div>
        ) : (
          messages.map((message) => (
            <ChatItem
              key={message.id}
              message={message}
              busy={busy}
              onConfirm={onConfirm}
              onFloorMap={onFloorMap}
              onEditBrief={onEditBrief}
              onOptionA={onOptionA}
              onPrompt={onPrompt}
              onCustomSuggestion={onCustomSuggestion}
              onClarify={onClarify}
            />
          ))
        )}
      </div>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex flex-shrink-0 flex-col gap-2 border-t border-line pt-3"
      >
        {upload && (
          <div className="flex items-center gap-2.5 rounded-lg border border-line bg-[#0c1322] p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={upload.dataUrl}
              alt="Floor plan preview"
              className="h-12 w-12 rounded-md bg-white object-contain"
            />
            <span className="min-w-0 flex-1 truncate text-[11px] text-ink/75">
              {upload.name} · {upload.width} × {upload.height} px
            </span>
            <button
              type="button"
              onClick={onRemoveUpload}
              aria-label="Remove floor plan image"
              className="rounded-md p-1.5 text-muted transition hover:bg-white/5 hover:text-ink"
            >
              <X size={13} />
            </button>
          </div>
        )}
        {uploadNote && (
          <p role="alert" className="text-[12px] text-red-300">
            {uploadNote}
          </p>
        )}
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          spellCheck={false}
          placeholder={placeholder}
          className="min-h-[76px] w-full resize-none rounded-xl border border-line bg-[#0c1322] px-3.5 py-3 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-muted/75 focus:border-accent/60"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] tracking-[0.3px] text-muted">
            Enter to send · Shift+Enter new line
          </span>
          <div className="flex items-center gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onAttach(file);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised px-2.5 py-1.5 text-[11px] text-ink/90 transition hover:border-accent/40"
            >
              <Upload size={11} /> Image
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-bold text-accent-ink transition hover:bg-accent-strong ${
                busy ? "busy-pulse" : ""
              }`}
            >
              {upload ? <ImageIcon size={11} /> : <Send size={11} />}
              {upload ? "Analyze" : "Send"}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}

function ChatItem({
  message,
  busy,
  onConfirm,
  onFloorMap,
  onEditBrief,
  onOptionA,
  onPrompt,
  onCustomSuggestion,
  onClarify,
}: {
  message: ChatMessage;
  busy: boolean;
  onConfirm: (brief: Brief, previous: Scene | null) => void;
  onFloorMap: (brief: Brief, previous: Scene | null) => void;
  onEditBrief: (prompt: string) => void;
  onOptionA: () => void;
  onPrompt: (prompt: string) => void;
  onCustomSuggestion: () => void;
  onClarify: (
    messageId: number,
    answers: Record<string, string>,
    summary: string,
  ) => void;
}) {
  const role = message.role;

  if (role === "system") {
    return (
      <div className="max-w-full">
        <div className="px-0.5 text-[12px] italic leading-relaxed text-ink/60">
          {message.kind === "text" ? message.text : null}
        </div>
      </div>
    );
  }

  const label =
    role === "user" ? "You" : role === "error" ? "Problem" : "FORM AI";

  return (
    <div
      className={`flex max-w-full flex-col gap-1.5 ${
        role === "user" ? "items-end" : ""
      }`}
    >
      <span
        className={`text-[10px] font-semibold uppercase tracking-[1px] ${
          role === "user" ? "text-[#9cc2f5]" : "text-ink/55"
        }`}
      >
        {label}
      </span>
      {message.kind === "typing" ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-line bg-raised px-3 py-2.5 text-[13px] text-ink/85">
          <span className="inline-flex gap-1">
            <i className="typing-dot" />
            <i className="typing-dot" />
            <i className="typing-dot" />
          </span>
          {message.text}
        </div>
      ) : message.kind === "interpretation" ? (
        <BriefReview
          packet={message.packet}
          previous={message.previous}
          onConfirm={onConfirm}
          onFloorMap={onFloorMap}
          onEdit={() => onEditBrief("")}
        />
      ) : message.kind === "completion" ? (
        <div className="grid w-full gap-2.5">
          <DesignExplanation scene={message.scene} brief={message.brief} />
          <p className="px-0.5 text-[13px] leading-relaxed text-ink/75">
            {message.text}
          </p>
        </div>
      ) : message.kind === "suggestions" ? (
        <div className="w-full">
          <LayoutSuggestions
            detail={message.detail}
            showRecommended={message.showRecommended}
            onOptionA={onOptionA}
            onPrompt={onPrompt}
            onCustom={onCustomSuggestion}
          />
        </div>
      ) : message.kind === "clarification" ? (
        <div className="w-full">
          <ClarificationCard
            text={message.text}
            questions={message.questions}
            disabled={busy}
            onSubmit={(answers, summary) =>
              onClarify(message.id, answers, summary)
            }
          />
        </div>
      ) : (
        <div
          className={`max-w-full whitespace-pre-wrap break-words rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed ${
            role === "user"
              ? "border-[#2f4a6e] bg-[#172a44] text-[#e0edff]"
              : role === "error"
                ? "border-red-900/60 bg-red-950/40 text-red-200"
                : "border-line bg-raised text-ink/90"
          }`}
        >
          {message.kind === "text" ? message.text : null}
        </div>
      )}
    </div>
  );
}
