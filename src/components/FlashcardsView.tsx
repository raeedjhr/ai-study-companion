"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  RotateCcw,
  Plus,
  Sparkles,
  BookOpen,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
  Loader2,
  Keyboard,
} from "lucide-react";
import {
  previewIntervals,
  formatIntervalLabel,
  type ReviewRating,
} from "@/lib/sm2";
import { useToast } from "./ToastProvider";
import type { FlashcardDTO, TopicSummary } from "@/types/study";

interface FlashcardsViewProps {
  documentId: string;
  maxPage: number;
  topics: TopicSummary[];
  onOpenCitation: (pageNumber: number) => void;
  onDataChanged: () => void;
}

export function FlashcardsView({
  documentId,
  maxPage,
  topics,
  onOpenCitation,
  onDataChanged,
}: FlashcardsViewProps) {
  const { notify } = useToast();
  const [cards, setCards] = useState<FlashcardDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<"due" | "all">("due");
  const [topicFilter, setTopicFilter] = useState<string>("all");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<FlashcardDTO | null>(null);
  const [frontInput, setFrontInput] = useState("");
  const [backInput, setBackInput] = useState("");
  const [topicInput, setTopicInput] = useState<string>("");
  const [pageInput, setPageInput] = useState(1);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const res = await studyFetch(`/api/flashcards?documentId=${documentId}`);
      const data = await res.json();
      setCards(data.flashcards ?? []);
    } catch {
      notify("Failed to load flashcards.", "error");
    } finally {
      setLoading(false);
    }
  }, [documentId, notify]);

  useEffect(() => {
    loadCards();
    setTopicFilter("all");
    setCurrentIndex(0);
    setFlipped(false);
  }, [loadCards]);

  const filteredCards = useMemo(() => {
    return cards.filter((c) => {
      if (filterMode === "due" && !c.isDue) return false;
      if (topicFilter !== "all" && c.topicId !== topicFilter) return false;
      return true;
    });
  }, [cards, filterMode, topicFilter]);

  const dueCount = useMemo(() => cards.filter((c) => c.isDue).length, [cards]);

  useEffect(() => {
    if (currentIndex >= filteredCards.length) {
      setCurrentIndex(0);
    }
    setFlipped(false);
  }, [filteredCards.length, filterMode, topicFilter, currentIndex]);

  const activeCard = filteredCards[currentIndex] ?? null;

  const intervals = useMemo(() => {
    if (!activeCard) return null;
    return previewIntervals({
      repetitions: activeCard.repetitions,
      interval: activeCard.interval,
      easeFactor: activeCard.easeFactor,
    });
  }, [activeCard]);

  const handleRate = useCallback(
    async (rating: ReviewRating) => {
      if (!activeCard || submittingReview) return;
      try {
        setSubmittingReview(true);
        const res = await studyFetch(`/api/flashcards/${activeCard.id}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Review failed.");

        const updated: FlashcardDTO = data.flashcard;
        setCards((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c))
        );
        setFlipped(false);
        if (filterMode === "all") {
          setCurrentIndex((idx) =>
            filteredCards.length > 0 ? (idx + 1) % filteredCards.length : 0
          );
        } else {
          setCurrentIndex(0);
        }
        notify(
          `Scheduled in ${formatIntervalLabel(updated.interval)} (EF ${updated.easeFactor.toFixed(
            2
          )})`,
          "success"
        );
        onDataChanged();
      } catch (err) {
        notify(err instanceof Error ? err.message : "Review failed.", "error");
      } finally {
        setSubmittingReview(false);
      }
    },
    [activeCard, submittingReview, filterMode, filteredCards.length, notify, onDataChanged]
  );

  // Keyboard shortcuts: Space to flip, 1-4 to rate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modalOpen || document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName)
      ) {
        return;
      }
      if (!activeCard) return;

      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        const map: Record<string, ReviewRating> = {
          "1": "again",
          "2": "hard",
          "3": "good",
          "4": "easy",
        };
        handleRate(map[e.key]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, activeCard, flipped, handleRate]);

  const openCreateModal = () => {
    setEditingCard(null);
    setFrontInput("");
    setBackInput("");
    setTopicInput(topics[0]?.id ?? "");
    setPageInput(1);
    setModalOpen(true);
  };

  const openEditModal = (card: FlashcardDTO) => {
    setEditingCard(card);
    setFrontInput(card.front);
    setBackInput(card.back);
    setTopicInput(card.topicId ?? "");
    setPageInput(card.pageNumber);
    setModalOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!frontInput.trim() || !backInput.trim()) {
      notify("Both front and back text are required.", "error");
      return;
    }

    try {
      const payload = {
        documentId,
        topicId: topicInput || null,
        front: frontInput.trim(),
        back: backInput.trim(),
        pageNumber: Math.min(maxPage, Math.max(1, Number(pageInput) || 1)),
      };

      const res = editingCard
        ? await studyFetch(`/api/flashcards/${editingCard.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await studyFetch("/api/flashcards", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed.");

      await loadCards();
      onDataChanged();
      setModalOpen(false);
      notify(editingCard ? "Flashcard updated." : "Flashcard created.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to save card.", "error");
    }
  };

  const handleDeleteCard = async (id: string) => {
    try {
      const res = await studyFetch(`/api/flashcards/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      setCards((prev) => prev.filter((c) => c.id !== id));
      onDataChanged();
      notify("Flashcard deleted.", "info");
    } catch {
      notify("Failed to delete flashcard.", "error");
    }
  };

  const handleAutoGenerate = async () => {
    try {
      setGenerating(true);
      const res = await studyFetch("/api/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate", documentId, count: 6 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Generation failed.");
      await loadCards();
      onDataChanged();
      notify(`Generated ${data.generatedCount} new flashcards.`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Generation failed.", "error");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              onClick={() => setFilterMode("due")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === "due"
                  ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Due Today ({dueCount})
            </button>
            <button
              onClick={() => setFilterMode("all")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === "all"
                  ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              All Cards ({cards.length})
            </button>
          </div>

          <select
            aria-label="Filter by topic" style={{maxWidth:"100%",minWidth:0}} value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All Topics</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleAutoGenerate}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Auto-Generate 6
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" /> New Card
          </button>
        </div>
      </div>

      {/* Interactive SM-2 Study Deck */}
      {loading ? (
        <div className="flex h-72 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading flashcards…
        </div>
      ) : activeCard ? (
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">
              Card {currentIndex + 1} of {filteredCards.length} •{" "}
              <span className="text-slate-700 dark:text-slate-300">
                {activeCard.topic?.name ?? "General"}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium dark:bg-slate-800">
                EF {activeCard.easeFactor.toFixed(2)} • Reps {activeCard.repetitions}
              </span>
              <button
                type="button"
                onClick={() => onOpenCitation(activeCard.pageNumber)}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300"
              >
                <BookOpen className="h-3 w-3" /> p. {activeCard.pageNumber}
              </button>
            </div>
          </div>

          {/* Flip Card */}
          <div
            className="perspective-1000 h-72 w-full cursor-pointer" role="button" tabIndex={0} aria-pressed={flipped}
            onKeyDown={e=>{if(e.key==="Enter") setFlipped(f=>!f)}}
            onClick={() => setFlipped((f) => !f)}
          >
            <div
              className={`preserve-3d relative h-full w-full  ${
                flipped ? "rotate-y-180" : ""
              }`}
            >
              {/* Front */}
              <div aria-hidden={flipped} className="backface-hidden overflow-auto absolute inset-0 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 shadow-md dark:border-slate-800 dark:bg-slate-900">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  Question
                </span>
                <p className="text-center text-lg font-semibold leading-snug text-slate-900 dark:text-white">
                  {activeCard.front}
                </p>
                <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
                  <RotateCcw className="h-3.5 w-3.5" />
                  Click card or press <kbd className="rounded border px-1.5 py-0.5 text-[10px]">Space</kbd> to reveal answer
                </div>
              </div>

              {/* Back */}
              <div aria-hidden={!flipped} className="backface-hidden overflow-auto rotate-y-180 absolute inset-0 flex flex-col justify-between rounded-2xl border-2 border-indigo-300 bg-indigo-50/50 p-7 shadow-md dark:border-indigo-800 dark:bg-indigo-950/40">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Answer
                </span>
                <p className="text-center text-base leading-relaxed text-slate-900 dark:text-slate-100">
                  {activeCard.back}
                </p>
                <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                  Rate your recall below using SM-2 (<kbd className="rounded border px-1 py-0.5 text-[10px]">1</kbd>–<kbd className="rounded border px-1 py-0.5 text-[10px]">4</kbd>)
                </div>
              </div>
            </div>
          </div>

          {/* SM-2 Rating Buttons */}
          {flipped && intervals ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(
                [
                  {
                    key: "again",
                    shortcut: "1",
                    label: "Again",
                    sub: "Score 1",
                    days: intervals.again,
                    cls: "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300",
                  },
                  {
                    key: "hard",
                    shortcut: "2",
                    label: "Hard",
                    sub: "Score 3",
                    days: intervals.hard,
                    cls: "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300",
                  },
                  {
                    key: "good",
                    shortcut: "3",
                    label: "Good",
                    sub: "Score 4",
                    days: intervals.good,
                    cls: "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300",
                  },
                  {
                    key: "easy",
                    shortcut: "4",
                    label: "Easy",
                    sub: "Score 5",
                    days: intervals.easy,
                    cls: "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300",
                  },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  disabled={submittingReview}
                  onClick={() => handleRate(btn.key)}
                  className={`flex flex-col items-center rounded-xl border px-3 py-3 transition active:scale-[0.98] disabled:opacity-50 ${btn.cls}`}
                >
                  <span className="text-xs font-bold">
                    {btn.label} ({btn.shortcut})
                  </span>
                  <span className="mt-0.5 text-[11px] font-semibold opacity-90">
                    {formatIntervalLabel(btn.days)}
                  </span>
                  <span className="text-[10px] opacity-65">{btn.sub}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
              <Keyboard className="h-3.5 w-3.5" />
              Shortcuts: Space = flip, 1 = Again, 2 = Hard, 3 = Good, 4 = Easy
            </div>
          )}
        </div>
      ) : (
        <div className="mx-auto max-w-xl rounded-2xl border border-emerald-200 bg-emerald-50/50 p-10 text-center dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {filterMode === "due" ? "You're all caught up!" : "No flashcards match this filter"}
          </h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {filterMode === "due"
              ? "Every due SM-2 card has been reviewed. Switch to All Cards to practice ahead or generate new ones."
              : "Try clearing the topic filter or creating a new flashcard."}
          </p>
          {filterMode === "due" && cards.length > 0 && (
            <button
              onClick={() => setFilterMode("all")}
              className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Browse All {cards.length} Cards
            </button>
          )}
        </div>
      )}

      {/* Deck List Management */}
      {cards.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
            Deck Library ({cards.length})
          </h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {cards.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {c.topic?.name ?? "General"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {c.isDue && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                          Due
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenCitation(c.pageNumber)}
                        className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        p. {c.pageNumber}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">
                    {c.front}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {c.back}
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400 dark:border-slate-800">
                  <span>
                    Interval: {formatIntervalLabel(c.interval)} • EF {c.easeFactor.toFixed(2)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditModal(c)}
                      className="rounded p-1 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                      aria-label="Edit card"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteCard(c.id)}
                      className="rounded p-1 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                      aria-label="Delete card"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {modalOpen && (
        <dialog ref={n=>{if(n && !n.open)n.showModal()}} aria-label="Flashcard editor" onCancel={()=>setModalOpen(false)} className="m-auto w-[min(94vw,32rem)] max-h-[90dvh] overflow-auto rounded-xl bg-transparent text-inherit backdrop:bg-black/40">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingCard ? "Edit Flashcard" : "Create Flashcard"}
              </h3>
              <button
                aria-label="Close editor" onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCard} className="space-y-3.5 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Front (Question)
                </label>
                <textarea
                  rows={2}
                  aria-label="Question" value={frontInput}
                  onChange={(e) => setFrontInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Back (Answer)
                </label>
                <textarea
                  rows={3}
                  aria-label="Answer" value={backInput}
                  onChange={(e) => setBackInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Topic
                  </label>
                  <select
                    aria-label="Topic" value={topicInput}
                    onChange={(e) => setTopicInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">General</option>
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Page #
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={maxPage}
                    value={pageInput}
                    onChange={(e) => setPageInput(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Save Card
                </button>
              </div>
            </form>
          </div>
        </dialog>
      )}
    </div>
  );
}
