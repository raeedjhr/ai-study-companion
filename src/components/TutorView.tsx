"use client";

import React, { useEffect, useRef, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  Send,
  Trash2,
  Bot,
  User,
  BookOpen,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { CitationText } from "./CitationText";
import { useToast } from "./ToastProvider";
import type { ChatMessageDTO } from "@/types/study";

interface TutorViewProps {
  documentId: string;
  documentTitle: string;
  sourceType?: "pdf" | "pptx" | "text";
  maxPage: number;
  onOpenCitation: (pageNumber: number) => void;
}

const STARTER_PROMPTS = [
  "Summarize the most important concepts for an exam.",
  "What are the key differences or comparisons in this deck?",
  "What formulas or definitions appear in the lecture?",
  "How do I bake sourdough bread? (tests strict grounding)",
];

export function TutorView({
  documentId,
  documentTitle,
  sourceType = "pdf",
  maxPage,
  onOpenCitation,
}: TutorViewProps) {
  const unitFull = sourceType === "pptx" ? "Slide" : "Page";
  const unitPlural = sourceType === "pptx" ? "slides" : "pages";
  const citeHint = sourceType === "pptx" ? "[Slide X]" : "[p. X]";
  const { notify } = useToast();
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    studyFetch(`/api/tutor?documentId=${documentId}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setMessages(data.messages ?? []);
      })
      .catch(() => {
        if (!cancelled) notify("Failed to load tutor chat.", "error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId, notify]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const optimisticUser: ChatMessageDTO = {
      id: `temp-${Date.now()}`,
      documentId,
      role: "user",
      content: trimmed,
      citedPages: [],
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUser]);
    setInput("");
    setSending(true);

    try {
      const res = await studyFetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId, message: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send message.");

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        data.userMessage,
        data.assistantMessage,
      ]);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      notify(err instanceof Error ? err.message : "Tutor request failed.", "error");
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    try {
      await studyFetch(`/api/tutor?documentId=${documentId}`, { method: "DELETE" });
      setMessages([]);
      notify("Chat history cleared.", "info");
    } catch {
      notify("Failed to clear chat history.", "error");
    }
  };

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/75 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                Page-Cited AI Tutor
              </h2>
              <span className="hidden items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 sm:inline-flex dark:bg-emerald-950/70 dark:text-emerald-300">
                <ShieldCheck className="h-3 w-3" /> Strictly Grounded
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Source: {documentTitle} ({maxPage} indexed {unitPlural})
            </p>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Chat Stream */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
            Loading conversation…
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-lg flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
              <BookOpen className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ask anything about your lecture
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Every factual claim cites exact <strong className="text-indigo-600 dark:text-indigo-400">{citeHint}</strong> {unitPlural} retrieved via BM25 ranking. Off-topic questions are politely declined.
            </p>
            <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200 dark:hover:border-indigo-700"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const notCovered =
              !isUser &&
              msg.content.toLowerCase().includes("not covered in the uploaded material");

            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
              >
                {!isUser && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? "bg-indigo-600 text-white"
                      : notCovered
                      ? "border border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200"
                      : "border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <div className="whitespace-pre-wrap">
                      <CitationText
                        text={msg.content}
                        maxPage={maxPage}
                        onCitationClick={onOpenCitation}
                      />
                    </div>
                  )}

                  {!isUser && msg.citedPages.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Sources:
                      </span>
                      {msg.citedPages.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onOpenCitation(p)}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                        >
                          <BookOpen className="h-2.5 w-2.5" />
                          {unitFull} {p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {isUser && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
              <Bot className="h-4 w-4" />
            </div>
            <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              Searching indexed pages & verifying citations…
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="flex items-center gap-2.5 border-t border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder={`Ask a question grounded in "${documentTitle}"…`}
          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Ask</span>
        </button>
      </form>
    </div>
  );
}
