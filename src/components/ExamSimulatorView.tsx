"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  Clock,
  Flag,
  CheckCircle2,
  XCircle,
  Play,
  Loader2,
  Zap,
  BookOpen,
  RotateCcw,
  Award,
  Sparkles,
  Trash2,
  Lightbulb,
} from "lucide-react";
import { CitationText } from "./CitationText";
import { useToast } from "./ToastProvider";
import type {
  DocumentSummary,
  ExamAttemptDTO,
  ExamQuestionDTO,
  ExamScopeMode,
  StudyTricksDTO,
} from "@/types/study";

interface ExamSimulatorViewProps {
  documents: DocumentSummary[];
  activeDocId: string | null;
  pendingDrillRequest?: {
    documentId: string;
    topicId: string;
    topicName: string;
    nonce: number;
  } | null;
  onDrillConsumed?: () => void;
  onOpenCitation: (pageNumber: number, documentId?: string) => void;
  onOpenStudyTricks?: (documentId: string) => void;
  onExamCompleted: () => void;
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function ExamSimulatorView({
  documents,
  activeDocId,
  pendingDrillRequest,
  onDrillConsumed,
  onOpenCitation,
  onOpenStudyTricks,
  onExamCompleted,
}: ExamSimulatorViewProps) {
  const { notify } = useToast();

  // History & active exam state
  const [exams, setExams] = useState<ExamAttemptDTO[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [activeExam, setActiveExam] = useState<ExamAttemptDTO | null>(null);
  const [creating, setCreating] = useState(false);

  // Setup configuration
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(
    activeDocId ? [activeDocId] : documents[0] ? [documents[0].id] : []
  );
  const [mode, setMode] = useState<"timed" | "adaptive">("timed");
  const [scopeMode, setScopeMode] = useState<ExamScopeMode>("all_slides");
  const [slideStart, setSlideStart] = useState<number>(1);
  const [slideEnd, setSlideEnd] = useState<number>(5);
  const [questionCount, setQuestionCount] = useState<5 | 10 | 20>(5);
  const [durationMinutes, setDurationMinutes] = useState(10);
  const [focusTopicId, setFocusTopicId] = useState<string>("");

  // Active runner state
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [checkingAdaptive, setCheckingAdaptive] = useState(false);
  const [adaptiveChecked, setAdaptiveChecked] = useState<
    Record<
      string,
      { isCorrect: boolean; aiFeedback: string; correctAnswer: string; explanation: string }
    >
  >({});

  // Cached study tricks for post-exam wrong-answer review links
  const [reviewTricksByDoc, setReviewTricksByDoc] = useState<Record<string, StudyTricksDTO>>({});

  // Stable refs so the countdown interval never resets on every tick
  const autoSubmittedRef = useRef(false);
  const submitFnRef = useRef<(auto?: boolean) => Promise<void>>(async () => {});

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await studyFetch("/api/exams");
      const data = await res.json();
      setExams(data.exams ?? []);
    } catch {
      notify("Failed to load exam history.", "error");
    } finally {
      setLoadingHistory(false);
    }
  }, [notify]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // Keep selectedDocIds clean if documents are added/removed or active doc changes initially
  useEffect(() => {
    setSelectedDocIds((prev) => {
      const validIds = prev.filter((id) => documents.some((d) => d.id === id));
      if (validIds.length > 0) return validIds;
      if (activeDocId && documents.some((d) => d.id === activeDocId)) return [activeDocId];
      return documents[0] ? [documents[0].id] : [];
    });
  }, [documents, activeDocId]);

  const primarySelectedDoc =
    documents.find((d) => d.id === selectedDocIds[0]) ?? documents[0] ?? null;

  useEffect(() => {
    if (!primarySelectedDoc) return;
    setSlideEnd((prev) => {
      if (prev < 1 || prev > primarySelectedDoc.pageCount) {
        return Math.min(5, primarySelectedDoc.pageCount);
      }
      return prev;
    });
    setSlideStart((prev) => Math.max(1, Math.min(prev, primarySelectedDoc.pageCount)));
  }, [primarySelectedDoc]);

  const startExam = useCallback(
    async (opts: {
      documentIds: string[];
      mode: "timed" | "adaptive";
      scopeMode: ExamScopeMode;
      slideStart?: number | null;
      slideEnd?: number | null;
      questionCount: 5 | 10 | 20;
      durationMinutes: number;
      focusTopicId?: string | null;
      strictFocus?: boolean;
      title?: string;
    }) => {
      if (opts.documentIds.length === 0) {
        notify("Select at least one document for the exam.", "error");
        return;
      }
      try {
        setCreating(true);
        const res = await studyFetch("/api/exams", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(opts),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to generate exam.");

        const created: ExamAttemptDTO = data.exam;
        setActiveExam(created);
        setCurrentIdx(0);
        setAnswers({});
        setFlaggedIds([]);
        setAdaptiveChecked({});
        setRemainingSeconds(created.durationSeconds);
        autoSubmittedRef.current = false;
        notify(
          `Started "${created.title}" (${created.questionCount} questions).`,
          "success"
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : "Failed to start exam.", "error");
      } finally {
        setCreating(false);
      }
    },
    [notify]
  );

  // Auto-launch targeted adaptive drill from Dashboard "Drill Weakest Topic"
  useEffect(() => {
    if (!pendingDrillRequest) return;
    onDrillConsumed?.();
    startExam({
      documentIds: [pendingDrillRequest.documentId],
      mode: "adaptive",
      scopeMode: "topic_focus",
      questionCount: 5,
      durationMinutes: 10,
      focusTopicId: pendingDrillRequest.topicId,
      strictFocus: true,
      title: `Targeted Drill: ${pendingDrillRequest.topicName}`,
    });
  }, [pendingDrillRequest, onDrillConsumed, startExam]);

  const handleSubmitExam = useCallback(
    async (auto = false) => {
      if (!activeExam || submitting || activeExam.status === "completed") return;
      try {
        setSubmitting(true);
        const res = await studyFetch(`/api/exams/${activeExam.id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            answers,
            flaggedIds,
            remainingSeconds: auto ? 0 : remainingSeconds,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Submission failed.");

        setActiveExam(data.exam);
        await loadHistory();
        onExamCompleted();
        notify(
          auto
            ? `Time expired — exam auto-submitted! Score: ${data.exam.scorePercent}%`
            : `Exam graded! Final score: ${data.exam.scorePercent}%`,
          auto ? "info" : "success"
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : "Submission failed.", "error");
      } finally {
        setSubmitting(false);
      }
    },
    [activeExam, submitting, answers, flaggedIds, remainingSeconds, loadHistory, onExamCompleted, notify]
  );

  useEffect(() => {
    submitFnRef.current = handleSubmitExam;
  }, [handleSubmitExam]);

  // Retain unsubmitted answers when switching study tabs in this session.
  useEffect(() => {
    if (!activeExam) return;
    const key = "study-draft-" + activeExam.id;
    try {
      if (activeExam.status === "completed") sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify({ answers, flaggedIds }));
    } catch { /* Private browsing may disable session storage. */ }
  }, [activeExam, answers, flaggedIds]);

  // Stable countdown interval (only recreates when exam id/status changes)
  const activeExamId = activeExam?.id ?? null;
  const activeExamStatus = activeExam?.status ?? null;
  useEffect(() => {
    if (!activeExamId || activeExamStatus !== "in_progress") return;

    if (!activeExam) return;
    const end = Date.parse(activeExam.startedAt) + activeExam.durationSeconds * 1000;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setRemainingSeconds(seconds);
      if (!seconds && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitFnRef.current(true);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [activeExamId, activeExamStatus, activeExam]);

  // Load Study Tricks for docs covered in completed exam review
  useEffect(() => {
    if (!activeExam || activeExam.status !== "completed") return;
    const uniqueDocIds = Array.from(
      new Set((activeExam.questions ?? []).map((q) => q.documentId))
    ).filter((id) => !reviewTricksByDoc[id]);
    if (uniqueDocIds.length === 0) return;

    let cancelled = false;
    Promise.all(
      uniqueDocIds.map(async (id) => {
        try {
          const r = await studyFetch(`/api/documents/${id}/tricks`);
          const data = await r.json();
          return { id, tricks: data.studyTricks as StudyTricksDTO | null };
        } catch {
          return { id, tricks: null };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      setReviewTricksByDoc((prev) => {
        const next = { ...prev };
        for (const item of results) {
          if (item.tricks) next[item.id] = item.tricks;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeExam, reviewTricksByDoc]);

  const openPastExam = async (id: string) => {
    try {
      const res = await studyFetch(`/api/exams/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load exam.");
      const exam: ExamAttemptDTO = data.exam;
      setActiveExam(exam);
      setCurrentIdx(0);
      const ansMap: Record<string, string> = {};
      const flags: string[] = [];
      for (const q of exam.questions ?? []) {
        if (q.userAnswer) ansMap[q.id] = q.userAnswer;
        if (q.isFlagged) flags.push(q.id);
      }
      if (exam.status === "in_progress") {
        try {
          const draft = JSON.parse(sessionStorage.getItem("study-draft-" + id) || "null");
          if (draft) {
            Object.assign(ansMap, draft.answers);
            for (const flag of draft.flaggedIds) if (!flags.includes(flag)) flags.push(flag);
          }
        } catch { /* Keep the server copy when the draft is unreadable. */ }
      }
      setAnswers(ansMap);
      setFlaggedIds(flags);
      setRemainingSeconds(exam.status === "completed" ? (exam.remainingSeconds ?? 0) : Math.max(0, Math.ceil((Date.parse(exam.startedAt) + exam.durationSeconds * 1000 - Date.now()) / 1000)));
      autoSubmittedRef.current = false;
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load exam.", "error");
    }
  };

  const deletePastExam = async (id: string) => {
    try {
      const res = await studyFetch(`/api/exams/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      setExams((prev) => prev.filter((e) => e.id !== id));
      notify("Exam attempt removed.", "info");
    } catch {
      notify("Failed to delete exam.", "error");
    }
  };

  const handleCheckAdaptive = async (q: ExamQuestionDTO) => {
    if (!activeExam || checkingAdaptive) return;
    const ans = answers[q.id] ?? "";
    if (!ans.trim()) {
      notify("Enter or select an answer first.", "error");
      return;
    }
    try {
      setCheckingAdaptive(true);
      const res = await studyFetch(`/api/exams/${activeExam.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_adaptive",
          questionId: q.id,
          answer: ans,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Check failed.");
      setAdaptiveChecked((prev) => ({
        ...prev,
        [q.id]: {
          isCorrect: data.isCorrect,
          aiFeedback: data.aiFeedback,
          correctAnswer: data.correctAnswer,
          explanation: data.explanation,
        },
      }));
      setActiveExam((prev) =>
        prev ? { ...prev, currentDifficulty: data.currentDifficulty } : prev
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Check failed.", "error");
    } finally {
      setCheckingAdaptive(false);
    }
  };

  const toggleFlag = (questionId: string) => {
    setFlaggedIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId]
    );
  };

  const toggleDocSelection = (id: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const availableTopics = documents
    .filter((d) => selectedDocIds.includes(d.id))
    .flatMap((d) => d.topics);

  const unitLabel = primarySelectedDoc?.sourceType === "pptx" ? "Slide" : "p.";

  const findMatchingTrick = (q: ExamQuestionDTO) => {
    const tricks = reviewTricksByDoc[q.documentId];
    if (!tricks) return null;
    const acronym =
      tricks.acronyms.find((a) => a.sourcePages.includes(q.pageNumber)) ??
      tricks.acronyms[0] ??
      null;
    const hook = tricks.memoryHooks.find((h) => h.pageNumber === q.pageNumber) ?? null;
    return { acronym, hook };
  };

  // ---------------- View 1: Active Exam Runner ----------------
  if (activeExam && activeExam.status === "in_progress") {
    const questions = activeExam.questions ?? [];
    const currentQ = questions[currentIdx];
    const answeredCount = questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length;
    const isLowTime = remainingSeconds <= 60;
    const checkedInfo = currentQ ? adaptiveChecked[currentQ.id] : undefined;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {activeExam.title}
              </h2>
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                {activeExam.mode}
              </span>
              {activeExam.mode === "adaptive" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                  <Sparkles className="h-2.5 w-2.5" /> Level: {activeExam.currentDifficulty}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {answeredCount} of {questions.length} answered • {flaggedIds.length} flagged
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-bold ${
                isLowTime
                  ? "border-rose-300 bg-rose-50 text-rose-700 animate-pulse dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300"
                  : "border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              }`}
            >
              <Clock className="h-4 w-4" />
              {formatTimer(remainingSeconds)}
            </div>
            <button
              onClick={() => handleSubmitExam(false)}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit Exam
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-9 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {currentQ && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white">
                      Q{currentIdx + 1}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {currentQ.topicName}
                    </span>
                    <span className="rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:border-slate-700">
                      {currentQ.difficulty}
                    </span>
                    <span className="rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:border-slate-700">
                      {currentQ.type === "mcq" ? "Multiple Choice" : "Short Answer"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleFlag(currentQ.id)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      flaggedIds.includes(currentQ.id)
                        ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        : "border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {flaggedIds.includes(currentQ.id) ? "Flagged" : "Flag"}
                  </button>
                </div>

                <h3 className="text-base font-semibold leading-relaxed text-slate-900 dark:text-white">
                  <CitationText
                    text={currentQ.prompt}
                    onCitationClick={(p) => onOpenCitation(p, currentQ.documentId)}
                  />
                </h3>

                {currentQ.type === "mcq" && currentQ.options ? (
                  <div className="space-y-2.5">
                    {currentQ.options.map((opt, oIdx) => {
                      const selected = answers[currentQ.id] === opt;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))
                          }
                          className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm transition ${
                            selected
                              ? "border-indigo-500 bg-indigo-50/70 text-indigo-950 shadow-sm dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-100"
                              : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-200 dark:hover:bg-slate-800/50"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                              selected
                                ? "border-indigo-600 bg-indigo-600 text-white"
                                : "border-slate-300 text-slate-500 dark:border-slate-600"
                            }`}
                          >
                            {String.fromCharCode(65 + oIdx)}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <textarea
                      rows={5}
                      value={answers[currentQ.id] ?? ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentQ.id]: e.target.value,
                        }))
                      }
                      placeholder="Write a clear, concise answer referencing key concepts from your slides…"
                      className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Short answers are graded against a rubric with exact slide citations.
                    </p>
                  </div>
                )}

                {activeExam.mode === "adaptive" && (
                  <div className="space-y-3 pt-1">
                    {!checkedInfo ? (
                      <button
                        type="button"
                        disabled={checkingAdaptive}
                        onClick={() => handleCheckAdaptive(currentQ)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300"
                      >
                        {checkingAdaptive ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                        Check Answer & Adapt Difficulty
                      </button>
                    ) : (
                      <div
                        className={`rounded-xl border p-4 text-xs leading-relaxed ${
                          checkedInfo.isCorrect
                            ? "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                            : "border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5 font-bold">
                          {checkedInfo.isCorrect ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <XCircle className="h-4 w-4 text-rose-600" />
                          )}
                          {checkedInfo.isCorrect ? "Correct!" : "Needs Review"}
                        </div>
                        <CitationText
                          text={checkedInfo.aiFeedback}
                          onCitationClick={(p) =>
                            onOpenCitation(p, currentQ.documentId)
                          }
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
                  >
                    Previous
                  </button>
                  {currentIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))
                      }
                      className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Next Question
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSubmitExam(false)}
                      disabled={submitting}
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Finish & Grade
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Question Palette */}
          <div className="lg:col-span-3">
            <div className="sticky top-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Question Palette
              </h4>
              <div className="grid grid-cols-5 gap-2">
                {questions.map((q, idx) => {
                  const answered = (answers[q.id] ?? "").trim().length > 0;
                  const flagged = flaggedIds.includes(q.id);
                  const current = idx === currentIdx;

                  let cls =
                    "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";
                  if (flagged) {
                    cls =
                      "border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-600 dark:bg-amber-950/70 dark:text-amber-300";
                  } else if (answered) {
                    cls =
                      "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300";
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      className={`h-9 rounded-lg border text-xs font-bold transition ${cls} ${
                        current ? "ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900" : ""
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-100" />
                  Answered
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" />
                  Flagged for review
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded border border-slate-200 bg-slate-50" />
                  Unanswered
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- View 2: Post-Exam Review Screen ----------------
  if (activeExam && activeExam.status === "completed") {
    const questions = activeExam.questions ?? [];
    const score = Math.round(activeExam.scorePercent ?? 0);

    return (
      <div className="space-y-5">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-4">
            <div
              className={`flex h-16 w-16 items-center justify-center rounded-2xl text-white shadow-sm ${
                score >= 80
                  ? "bg-emerald-600"
                  : score >= 60
                  ? "bg-amber-500"
                  : "bg-rose-600"
              }`}
            >
              <Award className="h-8 w-8" />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Exam Review • {activeExam.mode}
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {activeExam.title}
              </h2>
              <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                Score:{" "}
                <strong className="text-slate-900 dark:text-white">
                  {activeExam.scorePercent}%
                </strong>{" "}
                ({activeExam.correctCount} / {activeExam.questionCount} correct)
              </p>
            </div>
          </div>

          <button
            onClick={() => setActiveExam(null)}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New Exam / History
          </button>
        </div>

        <div className="space-y-3">
          {questions.map((q, idx) => {
            const matched = !q.isCorrect ? findMatchingTrick(q) : null;
            const docObj = documents.find((d) => d.id === q.documentId);
            const qUnit = docObj?.sourceType === "pptx" ? "Slide" : "p.";

            return (
              <div
                key={q.id}
                className={`rounded-2xl border bg-white p-5 shadow-sm dark:bg-slate-900 ${
                  q.isCorrect
                    ? "border-emerald-200 dark:border-emerald-900/60"
                    : "border-rose-200 dark:border-rose-900/60"
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {q.isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-600" />
                    )}
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Question {idx + 1}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {q.topicName}
                    </span>
                    <span className="rounded border px-1.5 py-0.5 text-[10px] uppercase text-slate-500">
                      {q.difficulty}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCitation(q.pageNumber, q.documentId)}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    <BookOpen className="h-3 w-3" /> {qUnit} {q.pageNumber}
                  </button>
                </div>

                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  <CitationText
                    text={q.prompt}
                    onCitationClick={(p) => onOpenCitation(p, q.documentId)}
                  />
                </p>

                <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/70">
                    <span className="font-semibold text-slate-500">Your Answer: </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {q.userAnswer || "(Unanswered)"}
                    </span>
                  </div>
                  <div className="rounded-lg bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Correct Reference:{" "}
                    </span>
                    <span className="text-emerald-950 dark:text-emerald-200">
                      {q.correctAnswer}
                    </span>
                  </div>
                </div>

                {(q.aiFeedback || q.explanation) && (
                  <div className="mt-2.5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-slate-300">
                    <CitationText
                      text={q.aiFeedback || q.explanation || ""}
                      onCitationClick={(p) => onOpenCitation(p, q.documentId)}
                    />
                  </div>
                )}

                {/* Wrong-answer guidance: link back to exact slide + Study Trick/Mnemonic */}
                {!q.isCorrect && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200">
                    <div className="flex items-start gap-2 min-w-0">
                      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="min-w-0">
                        <span className="font-bold">Study Trick to Review: </span>
                        {matched?.hook ? (
                          <span>{matched.hook.memoryAid}</span>
                        ) : matched?.acronym ? (
                          <span>
                            Mnemonic <strong>{matched.acronym.acronym}</strong> (“{matched.acronym.mnemonicPhrase}”)
                          </span>
                        ) : (
                          <span>
                            Re-read {qUnit} {q.pageNumber} and test yourself with the cue question.
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenCitation(q.pageNumber, q.documentId)}
                        className="rounded-md border border-indigo-300 bg-white px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                      >
                        Review {qUnit} {q.pageNumber}
                      </button>
                      {onOpenStudyTricks && (
                        <button
                          type="button"
                          onClick={() => onOpenStudyTricks(q.documentId)}
                          className="rounded-md bg-amber-500 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-600"
                        >
                          Open Tricks
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------------- View 3: Exam Setup & Past History ----------------
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <div className="xl:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Configure Slide-Based Test or Adaptive Quiz
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every question, option, distractor, and explanation is grounded directly in your uploaded deck with clickable [{unitLabel} X] citations.
          </p>
        </div>

        <div className="space-y-5">
          {/* Document Selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Source Document(s)
            </label>
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              {documents.map((doc) => {
                const checked = selectedDocIds.includes(doc.id);
                return (
                  <label
                    key={doc.id}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                      checked
                        ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-700 dark:bg-indigo-950/40"
                        : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDocSelection(doc.id)}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                        {doc.title}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {doc.pageCount} {doc.sourceType === "pptx" ? "sl" : "pg"}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Question Scope Selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Slide Coverage Scope
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "all_slides", label: "All Slides", sub: "Even coverage" },
                  { id: "slide_range", label: "Slide Range", sub: "From X to Y" },
                  { id: "topic_focus", label: "Topic Focus", sub: "Weak-topic weight" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScopeMode(opt.id)}
                  className={`rounded-xl border px-3 py-2 text-left transition ${
                    scopeMode === opt.id
                      ? "border-indigo-600 bg-indigo-50/80 text-indigo-900 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200"
                      : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="text-[10px] opacity-70">{opt.sub}</div>
                </button>
              ))}
            </div>

            {scopeMode === "slide_range" && primarySelectedDoc && (
              <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    From {unitLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={primarySelectedDoc.pageCount}
                    value={slideStart}
                    onChange={(e) =>
                      setSlideStart(
                        Math.max(1, Math.min(primarySelectedDoc.pageCount, Number(e.target.value) || 1))
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    To {unitLabel} (max {primarySelectedDoc.pageCount})
                  </label>
                  <input
                    type="number"
                    min={slideStart}
                    max={primarySelectedDoc.pageCount}
                    value={slideEnd}
                    onChange={(e) =>
                      setSlideEnd(
                        Math.max(slideStart, Math.min(primarySelectedDoc.pageCount, Number(e.target.value) || slideStart))
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
            )}

            {scopeMode === "topic_focus" && availableTopics.length > 0 && (
              <div className="mt-3">
                <select
                  value={focusTopicId}
                  onChange={(e) => setFocusTopicId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">All topics (inverse-mastery adaptive weighting)</option>
                  {availableTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({Math.round(t.masteryScore)}% mastery)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Mode Toggle */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Exam Mode
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode("timed")}
                className={`rounded-xl border p-3.5 text-left transition ${
                  mode === "timed"
                    ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-600 dark:bg-indigo-950/50"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Clock className="h-4 w-4 text-indigo-600" />
                  Timed Mock Exam
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Strict countdown, graded on submit with slide-by-slide review.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setMode("adaptive")}
                className={`rounded-xl border p-3.5 text-left transition ${
                  mode === "adaptive"
                    ? "border-violet-500 bg-violet-50/70 dark:border-violet-600 dark:bg-violet-950/50"
                    : "border-slate-200 hover:bg-slate-50 dark:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <Zap className="h-4 w-4 text-violet-600" />
                  Adaptive Practice
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Instant checks, live difficulty scaling, and rubric feedback.
                </p>
              </button>
            </div>
          </div>

          {/* Count & Timer */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Question Count
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([5, 10, 20] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setQuestionCount(cnt)}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      questionCount === cnt
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    }`}
                  >
                    {cnt} Qs
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Timer Duration
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={5}>5 minutes</option>
                <option value={10}>10 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={creating || selectedDocIds.length === 0}
            onClick={() =>
              startExam({
                documentIds: selectedDocIds,
                mode,
                scopeMode,
                slideStart: scopeMode === "slide_range" ? slideStart : null,
                slideEnd: scopeMode === "slide_range" ? slideEnd : null,
                questionCount,
                durationMinutes,
                focusTopicId: scopeMode === "topic_focus" ? focusTopicId || null : null,
                strictFocus: scopeMode === "topic_focus" && Boolean(focusTopicId),
              })
            }
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {creating
              ? "Generating Slide-Grounded Questions…"
              : `Launch ${mode === "adaptive" ? "Adaptive Practice" : "Timed Mock Exam"}`}
          </button>
        </div>
      </div>

      {/* Past Exam Attempts */}
      <div className="xl:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
          Exam History ({exams.length})
        </h3>
        {loadingHistory ? (
          <div className="flex h-40 items-center justify-center text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading history…
          </div>
        ) : exams.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
            No attempts yet. Choose your material and launch an exam.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
            {exams.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 transition hover:border-indigo-300 dark:border-slate-800 dark:hover:border-indigo-700"
              >
                <button
                  type="button"
                  onClick={() => openPastExam(ex.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {ex.title}
                    </span>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {ex.mode}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{ex.questionCount} Qs</span>
                    <span>•</span>
                    <span>
                      {ex.status === "completed" ? `${ex.scorePercent}%` : "In progress"}
                    </span>
                  </div>
                </button>
                <button
                  onClick={() => deletePastExam(ex.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                  title="Delete exam attempt"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
