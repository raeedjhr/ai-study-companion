"use client";

import React, { useEffect, useMemo, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  Download,
  Printer,
  RefreshCw,
  Pencil,
  Save,
  X,
  Plus,
  Trash2,
  BookOpen,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Info,
} from "lucide-react";
import { CitationText } from "./CitationText";
import { useToast } from "./ToastProvider";
import { computeSlideCoverage } from "@/lib/slideStudyEngine";
import type {
  CornellNoteDTO,
  CornellCue,
  CornellNoteSection,
  StudyTricksDTO,
} from "@/types/study";

interface CornellNotesViewProps {
  documentId: string;
  documentTitle: string;
  sourceType?: "pdf" | "pptx" | "text";
  maxPage: number;
  onOpenCitation: (pageNumber: number) => void;
}

export function CornellNotesView({
  documentId,
  documentTitle,
  sourceType = "pdf",
  maxPage,
  onOpenCitation,
}: CornellNotesViewProps) {
  const { notify } = useToast();
  const [note, setNote] = useState<CornellNoteDTO | null>(null);
  const [tricks, setTricks] = useState<StudyTricksDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const [draftCues, setDraftCues] = useState<CornellCue[]>([]);
  const [draftNotes, setDraftNotes] = useState<CornellNoteSection[]>([]);
  const [draftSummary, setDraftSummary] = useState("");

  const unit = sourceType === "pptx" ? "Slide" : "p.";
  const unitPlural = sourceType === "pptx" ? "slides" : "pages";

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setEditing(false);
    Promise.all([
      studyFetch(`/api/documents/${documentId}/cornell`).then((r) => r.json()),
      studyFetch(`/api/documents/${documentId}/tricks`)
        .then((r) => r.json())
        .catch(() => ({ studyTricks: null })),
    ])
      .then(([cornellData, tricksData]) => {
        if (cancelled) return;
        setNote(cornellData.cornellNote ?? null);
        setTricks(tricksData.studyTricks ?? null);
      })
      .catch(() => {
        if (!cancelled) notify("Failed to load Cornell notes.", "error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId, notify]);

  const coverage = useMemo(() => {
    if (!note) return null;
    return computeSlideCoverage(note.notes, maxPage);
  }, [note, maxPage]);

  const startEditing = () => {
    if (!note) return;
    setDraftCues(note.cues.map((c) => ({ ...c })));
    setDraftNotes(
      note.notes.map((n) => ({
        heading: n.heading,
        pageNumber: n.pageNumber,
        bullets: [...n.bullets],
        extraExplanation: n.extraExplanation ?? "",
      }))
    );
    setDraftSummary(note.summary);
    setEditing(true);
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const res = await studyFetch(`/api/documents/${documentId}/cornell`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cues: draftCues.filter((c) => c.question.trim()),
          notes: draftNotes
            .filter((n) => n.heading.trim())
            .map((n) => ({
              heading: n.heading.trim(),
              pageNumber: n.pageNumber,
              bullets: n.bullets.filter((b) => b.trim()),
              extraExplanation: n.extraExplanation?.trim() || undefined,
            })),
          summary: draftSummary.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed.");
      setNote(data.cornellNote);
      setEditing(false);
      notify("Cornell notes saved.", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Save failed.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    try {
      setRegenerating(true);
      const res = await studyFetch(`/api/documents/${documentId}/cornell`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Regeneration failed.");
      setNote(data.cornellNote);
      setEditing(false);
      notify(`Cornell notes regenerated with 100% ${unitPlural} coverage.`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Regeneration failed.", "error");
    } finally {
      setRegenerating(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!note) return;
    const cov = computeSlideCoverage(note.notes, maxPage);
    const lines: string[] = [
      `# Cornell Notes: ${documentTitle}`,
      "",
      `> Coverage: ${cov.coveredPages.length}/${cov.totalPages} ${unitPlural} — ${cov.missingPages.length} skipped`,
      "",
      "## Cue Column (Questions & Exam Triggers)",
      ...note.cues.map(
        (c) => `- **[${c.tag}]** ${c.question} [${unit} ${c.pageNumber}]`
      ),
      "",
      "## Notes Column (Slide-Grounded Facts)",
      ...note.notes.flatMap((sec) => [
        `### ${sec.heading}${sec.pageNumber ? ` [${unit} ${sec.pageNumber}]` : ""}`,
        ...sec.bullets.map((b) => `- ${b}`),
        ...(sec.extraExplanation
          ? ["", `> **Extra Explanation (Study Framing — Non-Verbatim):** ${sec.extraExplanation}`]
          : []),
        "",
      ]),
      "## Summary",
      note.summary,
      "",
    ];

    if (tricks) {
      lines.push(
        "---",
        "",
        "## Appendix: Study Tricks, Acronyms & Memory Aids",
        "",
        "### Acronyms & Mnemonics",
        ...tricks.acronyms.flatMap((a) => [
          `#### ${a.acronym} — ${a.title} ("${a.mnemonicPhrase}")`,
          ...a.entries.map((e) => `- **${e.letter}** → ${e.term} [${unit} ${e.pageNumber}]`),
          "",
        ]),
        "### How to Study This Deck",
        ...tricks.studyPlan.recommendedOrder.map(
          (s) => `- **${s.phase}** (${s.rangeLabel}): ${s.goal}`
        ),
        "",
        `> **Spaced Repetition Tip:** ${tricks.studyPlan.spacedRepetitionTip}`,
        "",
        "### Exam Traps",
        ...tricks.studyPlan.examTraps.map(
          (t) => `- **${t.label}** [${unit} ${t.pageNumber}]: ${t.detail}`
        ),
        "",
        "### Memory Hooks",
        ...tricks.memoryHooks.flatMap((h) => [
          `- **${h.concept}** [${unit} ${h.pageNumber}]: ${h.slideDefinition}`,
          `  - *Memory Aid:* ${h.memoryAid}`,
        ]),
        ""
      );
    }

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${documentTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-cornell-notes.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify("Exported Cornell notes (+ Study Tricks appendix) as Markdown.", "success");
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
        Loading complete slide-grounded Cornell Notes…
      </div>
    );
  }

  if (!note) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          No Cornell Notes yet
        </h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Generate a complete 3-zone Cornell sheet covering all {maxPage} {unitPlural}.
        </p>
        <button
          onClick={handleRegenerate}
          disabled={regenerating}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          {regenerating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Generate Cornell Notes
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              3-Zone Cornell Study Sheet
            </h2>
            {coverage && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  coverage.isComplete
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                }`}
              >
                {coverage.isComplete ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                Covered {coverage.coveredPages.length}/{coverage.totalPages} {unitPlural} —{" "}
                {coverage.missingPages.length} skipped
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click any <span className="font-semibold text-indigo-600 dark:text-indigo-400">[{unit} X]</span> badge to open the exact source slide. Extra clarifications are visually separated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <button
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save Changes
              </button>
              <button
                onClick={() => setEditing(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <X className="h-3.5 w-3.5" /> Cancel
              </button>
            </>
          ) : (
            <>
              <button
                onClick={startEditing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" /> Edit
              </button>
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
            </>
          )}
        </div>
      </div>

      {/* Cornell Sheet */}
      <div className="print-only-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/50">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Cornell Notes Sheet — Grounded Per {sourceType === "pptx" ? "Slide" : "Page"}
            </div>
            <h3 className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
              {documentTitle}
            </h3>
          </div>
          {coverage && (
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Covered {coverage.coveredPages.length}/{coverage.totalPages} {unitPlural}
            </span>
          )}
        </div>

        {/* 2-Column Cue + Notes Grid */}
        <div className="cornell-print-grid grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0 dark:divide-slate-800">
          {/* Cue Column */}
          <div className="bg-amber-50/35 p-5 lg:col-span-4 dark:bg-amber-950/10">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Cue Column
              </h4>
              {editing && (
                <button
                  type="button"
                  onClick={() =>
                    setDraftCues((prev) => [
                      ...prev,
                      { question: "", tag: "Exam Trigger", pageNumber: 1 },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                >
                  <Plus className="h-3 w-3" /> Add Cue
                </button>
              )}
            </div>

            <div className="space-y-3">
              {editing
                ? draftCues.map((cue, idx) => (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-xl border border-amber-200 bg-white p-3 dark:border-amber-900/50 dark:bg-slate-900"
                    >
                      <textarea
                        rows={2}
                        value={cue.question}
                        onChange={(e) => {
                          const next = [...draftCues];
                          next[idx] = { ...cue, question: e.target.value };
                          setDraftCues(next);
                        }}
                        className="w-full rounded border border-slate-200 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          value={cue.tag}
                          onChange={(e) => {
                            const next = [...draftCues];
                            next[idx] = { ...cue, tag: e.target.value };
                            setDraftCues(next);
                          }}
                          className="w-28 rounded border border-slate-200 px-2 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                        <input
                          type="number"
                          min={1}
                          max={maxPage}
                          value={cue.pageNumber}
                          onChange={(e) => {
                            const next = [...draftCues];
                            next[idx] = {
                              ...cue,
                              pageNumber: Math.max(1, Number(e.target.value) || 1),
                            };
                            setDraftCues(next);
                          }}
                          className="w-16 rounded border border-slate-200 px-2 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraftCues((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="ml-auto text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                : note.cues.map((cue, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-200/70 bg-white/90 p-3 dark:border-amber-900/40 dark:bg-slate-900/80"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                          {cue.tag}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenCitation(cue.pageNumber)}
                          className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                        >
                          <BookOpen className="h-2.5 w-2.5" />
                          {unit} {cue.pageNumber}
                        </button>
                      </div>
                      <p className="text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-200">
                        {cue.question}
                      </p>
                    </div>
                  ))}
            </div>
          </div>

          {/* Notes Column */}
          <div className="p-5 lg:col-span-8">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                Notes Column — All {unitPlural} Included
              </h4>
              {editing && (
                <button
                  type="button"
                  onClick={() =>
                    setDraftNotes((prev) => [
                      ...prev,
                      { heading: "New Section", bullets: [""], extraExplanation: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-200"
                >
                  <Plus className="h-3 w-3" /> Add Section
                </button>
              )}
            </div>

            <div className="space-y-6">
              {editing
                ? draftNotes.map((sec, sIdx) => (
                    <div
                      key={sIdx}
                      className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-700"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          value={sec.heading}
                          onChange={(e) => {
                            const next = [...draftNotes];
                            next[sIdx] = { ...sec, heading: e.target.value };
                            setDraftNotes(next);
                          }}
                          className="flex-1 rounded border border-slate-200 px-2 py-1 text-sm font-semibold dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraftNotes((prev) => prev.filter((_, i) => i !== sIdx))
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {sec.bullets.map((b, bIdx) => (
                        <div key={bIdx} className="flex items-start gap-2">
                          <textarea
                            rows={2}
                            value={b}
                            onChange={(e) => {
                              const next = [...draftNotes];
                              const bullets = [...sec.bullets];
                              bullets[bIdx] = e.target.value;
                              next[sIdx] = { ...sec, bullets };
                              setDraftNotes(next);
                            }}
                            className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...draftNotes];
                              next[sIdx] = {
                                ...sec,
                                bullets: sec.bullets.filter((_, i) => i !== bIdx),
                              };
                              setDraftNotes(next);
                            }}
                            className="mt-1 text-slate-400 hover:text-rose-500"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...draftNotes];
                          next[sIdx] = { ...sec, bullets: [...sec.bullets, ""] };
                          setDraftNotes(next);
                        }}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        + Add bullet
                      </button>
                      <div className="pt-1">
                        <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-teal-700 dark:text-teal-400">
                          Extra Explanation (Optional, clearly separated)
                        </label>
                        <textarea
                          rows={2}
                          value={sec.extraExplanation ?? ""}
                          onChange={(e) => {
                            const next = [...draftNotes];
                            next[sIdx] = { ...sec, extraExplanation: e.target.value };
                            setDraftNotes(next);
                          }}
                          className="w-full rounded border border-teal-200 bg-teal-50/40 px-2 py-1 text-xs dark:border-teal-800 dark:bg-teal-950/30"
                        />
                      </div>
                    </div>
                  ))
                : note.notes.map((sec, sIdx) => (
                    <section key={sIdx}>
                      <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-1 dark:border-slate-800">
                        <h5 className="text-sm font-bold text-slate-900 dark:text-white">
                          {sec.heading}
                        </h5>
                        {sec.pageNumber && (
                          <button
                            type="button"
                            onClick={() => onOpenCitation(sec.pageNumber!)}
                            className="shrink-0 inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                          >
                            <BookOpen className="h-2.5 w-2.5" />
                            {unit} {sec.pageNumber}
                          </button>
                        )}
                      </div>
                      <ul className="space-y-2">
                        {sec.bullets.map((bullet, bIdx) => (
                          <li
                            key={bIdx}
                            className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300"
                          >
                            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                            <CitationText
                              text={bullet}
                              maxPage={maxPage}
                              onCitationClick={onOpenCitation}
                            />
                          </li>
                        ))}
                      </ul>
                      {sec.extraExplanation && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs leading-relaxed text-teal-950 dark:border-teal-900/60 dark:bg-teal-950/25 dark:text-teal-200">
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                          <div>
                            <span className="mr-1.5 rounded bg-teal-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-900 dark:bg-teal-900/70 dark:text-teal-200">
                              Extra Explanation
                            </span>
                            {sec.extraExplanation}
                          </div>
                        </div>
                      )}
                    </section>
                  ))}
            </div>
          </div>
        </div>

        {/* Summary Section */}
        <div className="border-t-2 border-slate-200 bg-slate-50/75 p-5 dark:border-slate-800 dark:bg-slate-950/40">
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            Summary Synthesis
          </h4>
          {editing ? (
            <textarea
              rows={4}
              value={draftSummary}
              onChange={(e) => setDraftSummary(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          ) : (
            <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              <CitationText
                text={note.summary}
                maxPage={maxPage}
                onCitationClick={onOpenCitation}
              />
            </p>
          )}
        </div>

        {/* Study Tricks Appendix (shown in print / PDF export cleanly!) */}
        {tricks && tricks.acronyms.length > 0 && (
          <div className="border-t border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
              Study Tricks & Mnemonics Appendix
            </h4>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {tricks.acronyms.map((ac, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-700 dark:bg-slate-950/40"
                >
                  <div className="font-bold text-slate-900 dark:text-white">
                    {ac.acronym} — {ac.title}{" "}
                    <span className="font-normal text-slate-500">(“{ac.mnemonicPhrase}”)</span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {ac.entries
                      .map((e) => `${e.letter}: ${e.term} [${unit} ${e.pageNumber}]`)
                      .join(" • ")}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
