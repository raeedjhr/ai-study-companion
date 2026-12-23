"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  FileText,
  Presentation,
  StickyNote,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  Moon,
  Sun,
  Sparkles,
  GraduationCap,
  Search,
} from "lucide-react";
import type { DocumentSummary } from "@/types/study";

interface SidebarProps {
  documents: DocumentSummary[];
  activeDocId: string | null;
  darkMode: boolean;
  providerLabel: string;
  demoMode: boolean;
  onSelectDoc: (id: string) => void;
  onOpenUpload: () => void;
  onRenameDoc: (id: string, title: string) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onToggleTheme: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const SUBJECT_BADGE_STYLES: Record<string, string> = {
  ISP610: "bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300",
  ISP611: "bg-violet-100 text-violet-800 dark:bg-violet-950/80 dark:text-violet-300",
  ISP640: "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300",
  ITT569: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300",
  STA416: "bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300",
  Custom: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
};

export function Sidebar({
  documents,
  activeDocId,
  darkMode,
  providerLabel,
  demoMode,
  onSelectDoc,
  onOpenUpload,
  onRenameDoc,
  onDeleteDoc,
  onToggleTheme,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSubject, setSelectedSubject] = useState<string>("ALL");

  const subjects = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of documents) {
      if (d.subject) {
        counts.set(d.subject, (counts.get(d.subject) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (selectedSubject !== "ALL" && d.subject !== selectedSubject) return false;
      if (q) {
        const hay = `${d.title} ${d.subject ?? ""} ${d.fileName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [documents, selectedSubject, searchQuery]);

  const sourceIcon = (type: DocumentSummary["sourceType"]) => {
    if (type === "pdf") return <FileText className="h-4 w-4 text-rose-500 shrink-0" />;
    if (type === "pptx")
      return <Presentation className="h-4 w-4 text-amber-500 shrink-0" />;
    return <StickyNote className="h-4 w-4 text-emerald-500 shrink-0" />;
  };

  const startEdit = (doc: DocumentSummary) => {
    setEditingId(doc.id);
    setEditTitle(doc.title);
    setConfirmDeleteId(null);
  };

  const submitEdit = async () => {
    if (!editingId || !editTitle.trim()) return;
    await onRenameDoc(editingId, editTitle.trim());
    setEditingId(null);
  };

  const sidebarContent = (
    <div className="flex h-full w-72 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-sm">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              StudyPilot AI
            </h1>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Sem 5 Study Hub
            </p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Upload CTA + Search + Subject Filter */}
      <div className="space-y-2.5 p-3">
        <button
          onClick={() => {
            onOpenUpload();
            onCloseMobile?.();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99]"
        >
          <Plus className="h-4 w-4" />
          Add material
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search library" placeholder="Search notes or subject…"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {subjects.length > 0 && (
          <div className="flex min-h-12 flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setSelectedSubject("ALL")}
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                selectedSubject === "ALL"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              All ({documents.length})
            </button>
            {subjects.map(([subj, count]) => (
              <button
                key={subj}
                type="button"
                onClick={() => setSelectedSubject(subj)}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  selectedSubject === subj
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {subj} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Document List */}
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="mb-1.5 flex items-center justify-between px-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Library ({filteredDocs.length})
          </span>
        </div>

        {filteredDocs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <BookOpen className="mx-auto mb-2 h-6 w-6 opacity-50" />
            {documents.length === 0
              ? "No documents yet. Upload a PDF, PPTX, or paste lecture notes to get started."
              : "No matching documents found."}
          </div>
        ) : (
          <div className="space-y-1.5">
            {filteredDocs.map((doc) => {
              const isActive = doc.id === activeDocId;
              const isEditing = editingId === doc.id;
              const isConfirmDelete = confirmDeleteId === doc.id;
              const badgeCls =
                (doc.subject && SUBJECT_BADGE_STYLES[doc.subject]) ||
                "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";

              return (
                <div
                  key={doc.id}
                  className={`group rounded-xl border p-2.5 transition-all ${
                    isActive
                      ? "border-indigo-200 bg-indigo-50/80 shadow-sm dark:border-indigo-800/70 dark:bg-indigo-950/50"
                      : "border-transparent bg-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50"
                  }`}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") submitEdit();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="w-full rounded-md border border-indigo-400 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        onClick={submitEdit}
                        className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                        aria-label="Save title"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDoc(doc.id);
                          onCloseMobile?.();
                        }}
                        className="flex w-full items-start gap-2.5 text-left"
                      >
                        <div className="mt-0.5">{sourceIcon(doc.sourceType)}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {doc.subject && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${badgeCls}`}
                              >
                                {doc.subject}
                              </span>
                            )}
                          </div>
                          <div
                            className={`mt-0.5 truncate text-xs font-semibold ${
                              isActive
                                ? "text-indigo-900 dark:text-indigo-100"
                                : "text-slate-800 dark:text-slate-200"
                            }`}
                          >
                            {doc.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {doc.pageCount} {doc.sourceType === "pptx" ? "sl" : "pg"}
                            </span>
                            <span>•</span>
                            <span>{doc.wordCount.toLocaleString()} w</span>
                            {doc.dueFlashcardCount > 0 && (
                              <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                {doc.dueFlashcardCount} due
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Inline actions */}
                      <div className="mt-1.5 flex items-center justify-end gap-1 border-t border-slate-200/60 pt-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 dark:border-slate-700/50">
                        {isConfirmDelete ? (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="text-rose-600 dark:text-rose-400">Delete?</span>
                            <button
                              onClick={async () => {
                                await onDeleteDoc(doc.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-rose-600 px-1.5 py-0.5 font-semibold text-white hover:bg-rose-700"
                            >
                              Yes
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              onClick={() => startEdit(doc)}
                              className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                              title="Rename document"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(doc.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                              title="Delete document"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer: AI Mode + Theme toggle */}
      <div className="border-t border-slate-200 p-3.5 space-y-2.5 dark:border-slate-800">
        <div
          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
            demoMode
              ? "border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
              : "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold truncate">
              {demoMode ? "Local study mode" : `AI: ${providerLabel}`}
            </div>
            <div className="truncate opacity-80">
              {demoMode ? "Saved in this browser" : "Live LLM connected"}
            </div>
          </div>
        </div>

        <button
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <span className="flex items-center gap-2">
            {darkMode ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-indigo-600" />
            )}
            {darkMode ? "Light Mode" : "Dark Mode"}
          </span>
          <span className="text-[10px] uppercase tracking-wide text-slate-400">
            Toggle
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="no-print hidden h-full shrink-0 lg:block">{sidebarContent}</aside>
      {mobileOpen && (
        <dialog aria-label="Library" ref={n=>{if(n && !n.open)n.showModal()}} onCancel={onCloseMobile} className="no-print fixed inset-0 flex h-dvh max-h-none w-full max-w-none bg-transparent lg:hidden">
          <div className="relative z-10 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/50"
            onClick={onCloseMobile}
          />
        </dialog>
      )}
    </>
  );
}
