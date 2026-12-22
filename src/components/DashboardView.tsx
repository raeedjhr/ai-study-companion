"use client";

import React from "react";
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  Tooltip,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import {
  Flame,
  Layers,
  Target,
  Trophy,
  Zap,
  BookOpen,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";
import type { AnalyticsDTO, RadarTopicPoint } from "@/types/study";

interface DashboardViewProps {
  analytics: AnalyticsDTO | null;
  loading: boolean;
  activeDocTitle?: string;
  onDrillWeakestTopic: (topic: RadarTopicPoint) => void;
  onGoToFlashcards: () => void;
  onOpenCitation: (pageNumber: number) => void;
}

export function DashboardView({
  analytics,
  loading,
  activeDocTitle,
  onDrillWeakestTopic,
  onGoToFlashcards,
  onOpenCitation,
}: DashboardViewProps) {
  if (loading || !analytics) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-80 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          <div className="h-80 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  const { kpis, radarData, scoreTrend } = analytics;
  const weakest = kpis.weakestTopic;

  const masteryColor = (score: number) => {
    if (score < 50) return "text-rose-600 dark:text-rose-400";
    if (score < 75) return "text-amber-600 dark:text-amber-400";
    return "text-emerald-600 dark:text-emerald-400";
  };

  const masteryBar = (score: number) => {
    if (score < 50) return "bg-rose-500";
    if (score < 75) return "bg-amber-500";
    return "bg-emerald-500";
  };

  return (
    <div className="space-y-6">
      {/* Weakest Topic Action Banner */}
      {weakest && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 p-5 text-white shadow-md sm:flex-row sm:items-center dark:border-indigo-800">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
              Weakest Topic Detected
            </div>
            <h2 className="text-lg font-bold">
              {weakest.fullName}{" "}
              <span className="font-normal text-indigo-100">
                ({weakest.mastery}% mastery)
              </span>
            </h2>
            <p className="max-w-2xl text-xs text-indigo-100/90">
              {activeDocTitle ? `${activeDocTitle} — ` : ""}
              Launch a targeted adaptive quiz weighted to close your knowledge gap on{" "}
              {weakest.fullName}.
            </p>
          </div>
          <button
            onClick={() => onDrillWeakestTopic(weakest)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-indigo-700 shadow-sm transition hover:bg-indigo-50 active:scale-[0.98]"
          >
            <Zap className="h-4 w-4 text-amber-500" />
            Drill Weakest Topic
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div
          onClick={onGoToFlashcards}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Due Flashcards
            </span>
            <div className="rounded-lg bg-amber-100 p-2 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400">
              <Layers className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-slate-900 dark:text-white">
              {kpis.dueFlashcards}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              / {kpis.totalFlashcards} total
            </span>
          </div>
          <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
            Review due queue <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Average Exam Score
            </span>
            <div className="rounded-lg bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
              <Trophy className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-slate-900 dark:text-white">
              {kpis.averageExamScore !== null ? `${kpis.averageExamScore}%` : "—"}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {kpis.completedExamsCount} completed
            </span>
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.completedExamsCount > 0
              ? "Combines timed & adaptive attempts"
              : "Take your first mock exam to track"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Study Streak
            </span>
            <div className="rounded-lg bg-orange-100 p-2 text-orange-600 dark:bg-orange-950/70 dark:text-orange-400">
              <Flame className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-slate-900 dark:text-white">
              {kpis.studyStreak}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {kpis.studyStreak === 1 ? "day" : "days"}
            </span>
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Keep reviewing daily to maintain momentum
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Weakest Topic
            </span>
            <div className="rounded-lg bg-rose-100 p-2 text-rose-600 dark:bg-rose-950/70 dark:text-rose-400">
              <Target className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="truncate text-base font-bold text-slate-900 dark:text-white">
              {weakest ? weakest.fullName : "—"}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`text-xs font-bold ${
                  weakest ? masteryColor(weakest.mastery) : "text-slate-400"
                }`}
              >
                {weakest ? `${weakest.mastery}% mastery` : "No topics yet"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Weak-Topic Radar Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Weak-Topic Mastery Radar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                65% quiz accuracy + 35% SM-2 flashcard retention (0–100%)
              </p>
            </div>
          </div>

          {radarData.length >= 3 ? (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
                  <PolarGrid stroke="#94a3b8" strokeOpacity={0.35} />
                  <PolarAngleAxis
                    dataKey="topic"
                    tick={{ fill: "#64748b", fontSize: 11, fontWeight: 500 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 100]}
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    tickCount={5}
                  />
                  <Radar
                    name="Mastery %"
                    dataKey="mastery"
                    stroke="#6366f1"
                    strokeWidth={2}
                    fill="#6366f1"
                    fillOpacity={0.32}
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value}%`, "Mastery"]}
                    labelFormatter={(label, payload) => {
                      const pt = payload?.[0]?.payload as RadarTopicPoint | undefined;
                      return pt?.fullName ?? String(label);
                    }}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "rgba(255,255,255,0.98)",
                      color: "#0f172a",
                      fontSize: "12px",
                    }}
                    itemStyle={{ color: "#312e81", fontWeight: 600 }}
                    labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-80 items-center justify-center rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Add at least 3 extracted topics to render the radar chart.
            </div>
          )}
        </div>

        {/* Exam Score Trend */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Exam Score Trend
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chronological progress across completed timed & adaptive sessions
            </p>
          </div>

          {scoreTrend.length > 0 ? (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={scoreTrend}
                  margin={{ top: 10, right: 20, left: -10, bottom: 5 }}
                >
                  <defs>
                    <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    strokeOpacity={0.25}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#64748b", fontSize: 11 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: "#64748b", fontSize: 11 }}
                    unit="%"
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value}%`, "Score"]}
                    labelFormatter={(_, payload) => {
                      const pt = payload?.[0]?.payload as
                        | { title: string; mode: string }
                        | undefined;
                      return pt ? `${pt.title} (${pt.mode})` : "";
                    }}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "rgba(255,255,255,0.98)",
                      color: "#0f172a",
                      fontSize: "12px",
                    }}
                    itemStyle={{ color: "#312e81", fontWeight: 600 }}
                    labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#6366f1"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#scoreGrad)"
                    dot={{ r: 5, fill: "#6366f1", strokeWidth: 2, stroke: "#fff" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-80 items-center justify-center rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Complete a mock exam or adaptive quiz to see your score trend.
            </div>
          )}
        </div>
      </div>

      {/* Topic Breakdown Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Topic Mastery Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sorted from lowest to highest mastery — click a page badge to inspect source notes.
            </p>
          </div>
        </div>

        {radarData.length === 0 ? (
          <p className="text-xs text-slate-500">No topics extracted for this document yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {radarData.map((t) => (
              <div
                key={t.topicId}
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.fullName}
                    </span>
                    {t.sourcePages.slice(0, 3).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onOpenCitation(p)}
                        className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        p. {p}
                      </button>
                    ))}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {t.description}
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="w-32">
                    <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
                      <span className={masteryColor(t.mastery)}>{t.mastery}%</span>
                      <span className="text-slate-400">
                        {t.flashcardCount} cards
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${masteryBar(
                          t.mastery
                        )}`}
                        style={{ width: `${t.mastery}%` }}
                      />
                    </div>
                  </div>
                  <button
                    onClick={() => onDrillWeakestTopic(t)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                  >
                    Drill
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
