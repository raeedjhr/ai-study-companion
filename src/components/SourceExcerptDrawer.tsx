"use client";

import React, { useEffect, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Search,
  Loader2,
} from "lucide-react";
import type { DocumentPageDTO } from "@/types/study";

interface SourceExcerptDrawerProps {
  open: boolean;
  documentId: string | null;
  documentTitle?: string;
  sourceType?: "pdf" | "pptx" | "text";
  initialPageNumber: number;
  highlightQuery?: string;
  onClose: () => void;
}

function highlightMatches(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return text;

  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const splitRegex = new RegExp(`(${escaped})`, "gi");
  const lowerQuery = trimmed.toLowerCase();
  const parts = text.split(splitRegex);
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQuery ? (
      <mark
        key={idx}
        className="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-500/40 dark:text-amber-100"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function SourceExcerptDrawer({
  open,
  documentId,
  documentTitle,
  sourceType,
  initialPageNumber,
  highlightQuery = "",
  onClose,
}: SourceExcerptDrawerProps) {
  const [pages, setPages] = useState<DocumentPageDTO[]>([]);
  const [loadedDocId, setLoadedDocId] = useState<string | null>(null);
  const [loadedTitle, setLoadedTitle] = useState<string>("");
  const [loadedSourceType, setLoadedSourceType] = useState<"pdf" | "pptx" | "text">("pdf");
  const [loading, setLoading] = useState(false);
  const [activePage, setActivePage] = useState(initialPageNumber);
  const [search, setSearch] = useState(highlightQuery);

  useEffect(() => {
    setActivePage(initialPageNumber);
  }, [initialPageNumber, open]);

  useEffect(() => {
    setSearch(highlightQuery);
  }, [highlightQuery, open]);

  useEffect(() => {
    if (!open || !documentId) return;
    if (loadedDocId === documentId && pages.length > 0) return;

    let cancelled = false;
    setLoading(true);
    setPages([]);
    studyFetch(`/api/documents/${documentId}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data.document?.pages) {
          setPages(data.document.pages);
          setLoadedTitle(data.document.title ?? "");
          setLoadedSourceType(data.document.sourceType ?? "pdf");
          setLoadedDocId(documentId);
        }
      })
      .catch(() => {
        if (!cancelled) setPages([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, documentId, loadedDocId, pages.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const effectiveType = sourceType || loadedSourceType;
  const unitFull = effectiveType === "pptx" ? "Slide" : "Page";
  const unitShort = effectiveType === "pptx" ? "Slide" : "p.";

  const currentPage =
    pages.find((p) => p.pageNumber === activePage) ?? pages[0] ?? null;
  const currentIdx = currentPage
    ? pages.findIndex((p) => p.pageNumber === currentPage.pageNumber)
    : -1;

  return (
    <dialog ref={n=>{if(n && !n.open)n.showModal()}} aria-label="Source excerpt" onCancel={onClose} className="no-print fixed inset-0 flex h-dvh max-h-none w-full max-w-none justify-end bg-slate-950/40 text-inherit">
      <div className="flex-1" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 pr-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
              <FileText className="h-3.5 w-3.5" />
              Source {unitFull} Excerpt
            </div>
            <h3 className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {documentTitle || loadedTitle || "Uploaded Document"}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close source panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation & search bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentIdx <= 0}
                onClick={() =>
                  currentIdx > 0 && setActivePage(pages[currentIdx - 1].pageNumber)
                }
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="rounded-md bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                {unitFull} {currentPage?.pageNumber ?? activePage} of {pages.length || "?"}
              </span>
              <button
                type="button"
                disabled={currentIdx === -1 || currentIdx >= pages.length - 1}
                onClick={() =>
                  currentIdx < pages.length - 1 &&
                  setActivePage(pages[currentIdx + 1].pageNumber)
                }
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {currentPage && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {currentPage.wordCount} words
              </span>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Highlight phrase on this ${unitFull.toLowerCase()}…`}
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex h-40 items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading {unitFull.toLowerCase()} excerpt…
            </div>
          ) : currentPage ? (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-4 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap dark:border-indigo-900/60 dark:bg-indigo-950/20 dark:text-slate-200">
              {highlightMatches(currentPage.content, search)}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {unitFull} excerpt unavailable.
            </div>
          )}
        </div>

        {/* Footer quick pills */}
        {pages.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-200 px-5 py-3 dark:border-slate-800">
            {pages.map((p) => (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => setActivePage(p.pageNumber)}
                className={`shrink-0 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  p.pageNumber === activePage
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {unitShort} {p.pageNumber}
              </button>
            ))}
          </div>
        )}
      </aside>
    </dialog>
  );
}
