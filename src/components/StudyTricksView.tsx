"use client";

import React, { useEffect, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  Lightbulb,
  RefreshCw,
  Download,
  Printer,
  BookOpen,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Loader2,
  Sparkles,
  Compass,
} from "lucide-react";
import { useToast } from "./ToastProvider";
import type { StudyTricksDTO } from "@/types/study";

interface StudyTricksViewProps {
  documentId: string;
  documentTitle: string;
  sourceType?: "pdf" | "pptx" | "text";
  onOpenCitation: (pageNumber: number) => void;
}

export function StudyTricksView({
  documentId,
  documentTitle,
  sourceType = "pdf",
  onOpenCitation,
}: StudyTricksViewProps) {
  const { notify } = useToast();
  const [tricks, setTricks] = useState<StudyTricksDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);

  const unit = sourceType === "pptx" ? "Slide" : "p.";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    studyFetch(`/api/documents/${documentId}/tricks`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setTricks(data.studyTricks ?? null);
      })
      .catch(() => {
        if (!cancelled) notify("Failed to load study tricks.", "error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId, notify]);

  const handleRegenerate = async () => {
    try {
      setRegenerating(true);
      const res = await studyFetch(`/api/documents/${documentId}/tricks`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Regeneration failed.");
      setTricks(data.studyTricks);
      notify("Study tricks & mnemonics regenerated from slides.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to regenerate.", "error");
    } finally {
      setRegenerating(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!tricks) return;
    const lines: string[] = [
      `# Study Tricks & Memory Aids: ${documentTitle}`,
      "",
      "## Acronyms & Mnemonics",
      ...tricks.acronyms.flatMap((a) => [
        `### ${a.acronym} — ${a.title}`,
        `> Mnemonic phrase: **${a.mnemonicPhrase}**`,
        ...a.entries.map(
          (e) => `- **${e.letter}** → ${e.term} [${unit} ${e.pageNumber}]`
        ),
        "",
      ]),
      "## How to Study This Deck",
      ...tricks.studyPlan.recommendedOrder.map(
        (s) => `- **${s.phase}** (${s.rangeLabel}): ${s.goal}`
      ),
      "",
      "### Active Recall Steps",
      ...tricks.studyPlan.activeRecallSteps.map((st, idx) => `${idx + 1}. ${st}`),
      "",
      `### Spaced Repetition Tip`,
      tricks.studyPlan.spacedRepetitionTip,
      "",
      "### Exam Traps & Easily Confused Terms",
      ...tricks.studyPlan.examTraps.map(
        (t) => `- **${t.label}** [${unit} ${t.pageNumber}]: ${t.detail}`
      ),
      "",
      "## Memory Hooks & Analogies",
      ...tricks.memoryHooks.flatMap((h) => [
        `### ${h.concept} [${unit} ${h.pageNumber}]`,
        `- Slide Definition: ${h.slideDefinition}`,
        `- Memory Aid (non-verbatim hook): ${h.memoryAid}`,
        "",
      ]),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${documentTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-study-tricks.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Exported Study Tricks as Markdown.", "success");
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
        Building acronyms & study roadmap…
      </div>
    );
  }

  if (!tricks) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
        <Lightbulb className="mx-auto mb-2 h-9 w-9 text-amber-500" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          No study tricks generated yet
        </h3>
        <button
          onClick={handleRegenerate}
          disabled={regenerating}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          {regenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Generate Study Tricks
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Lightbulb className="h-4 w-4 text-amber-500" />
            Study Tricks, Acronyms & Memory Aids
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Strictly grounded in your uploaded slides — every letter maps to a real slide term with a clickable citation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleRegenerate}
            disabled={regenerating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? "animate-spin" : ""}`} />
            Regenerate
          </button>
          <button
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Markdown
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Acronyms & Mnemonics */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Brain className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          Acronyms & Mnemonics ({tricks.acronyms.length})
        </h3>

        {tricks.acronyms.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            No multi-item lists detected in this deck yet. Upload a deck with bulleted frameworks or click Regenerate.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {tricks.acronyms.map((ac, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-indigo-200/80 bg-white p-5 shadow-sm dark:border-indigo-900/60 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1">
                      {ac.acronym.split("").map((ch, lIdx) => (
                        <span
                          key={lIdx}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-sm font-extrabold text-white shadow-sm"
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                    <h4 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
                      {ac.title}
                    </h4>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                    “{ac.mnemonicPhrase}”
                  </span>
                </div>

                <ul className="mt-3.5 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {ac.entries.map((entry, eIdx) => (
                    <li
                      key={eIdx}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
                    >
                      <span className="min-w-0">
                        <strong className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-indigo-100 text-[11px] font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                          {entry.letter}
                        </strong>
                        {entry.term}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenCitation(entry.pageNumber)}
                        className="shrink-0 inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        {unit} {entry.pageNumber}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* How to Study This Deck */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Compass className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            How to Study This Deck
          </h3>

          <div className="space-y-3">
            {tricks.studyPlan.recommendedOrder.map((step, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {step.phase}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      step.pageNumbers[0] && onOpenCitation(step.pageNumbers[0])
                    }
                    className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300"
                  >
                    {step.rangeLabel}
                  </button>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {step.goal}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Recall Steps
            </h4>
            <ul className="space-y-1.5">
              {tricks.studyPlan.activeRecallSteps.map((s, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
            <strong className="font-bold">Spaced Repetition Tip: </strong>
            {tricks.studyPlan.spacedRepetitionTip}
          </div>
        </div>

        {/* Exam Traps */}
        <div className="lg:col-span-5 rounded-2xl border border-amber-200/90 bg-white p-5 shadow-sm dark:border-amber-900/60 dark:bg-slate-900">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            Exam Traps & Easily Confused Terms
          </h3>
          <div className="space-y-2.5">
            {tricks.studyPlan.examTraps.map((trap, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-amber-200/70 bg-amber-50/45 p-3 dark:border-amber-900/40 dark:bg-amber-950/20"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-300">
                    {trap.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenCitation(trap.pageNumber)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                  >
                    <BookOpen className="h-2.5 w-2.5" />
                    {unit} {trap.pageNumber}
                  </button>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {trap.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Memory Hooks / Quick Analogies */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          Memory Hooks & Quick Analogies
        </h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tricks.memoryHooks.map((hook, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {hook.concept}
                </h4>
                <button
                  type="button"
                  onClick={() => onOpenCitation(hook.pageNumber)}
                  className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                >
                  <BookOpen className="h-2.5 w-2.5" />
                  {unit} {hook.pageNumber}
                </button>
              </div>
              <div className="mt-2.5 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                <span className="font-bold text-slate-500 dark:text-slate-400">
                  Slide Fact:{" "}
                </span>
                {hook.slideDefinition}
              </div>
              <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2.5 text-xs text-violet-950 dark:border-violet-900/50 dark:bg-violet-950/30 dark:text-violet-200">
                <span className="mr-1.5 rounded bg-violet-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-900 dark:bg-violet-900/70 dark:text-violet-200">
                  Memory Aid
                </span>
                {hook.memoryAid}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
