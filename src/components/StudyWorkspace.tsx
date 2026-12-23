"use client";

import React, { useCallback, useEffect, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import {
  LayoutDashboard,
  FileSpreadsheet,
  Lightbulb,
  Layers,
  GraduationCap,
  MessageSquareText,
  Menu,
  Upload,
} from "lucide-react";
import { Sidebar } from "./Sidebar";
import { UploadModal } from "./UploadModal";
import { DashboardView } from "./DashboardView";
const CornellNotesView = React.lazy(() => import("./CornellNotesView").then(m=>({default:m.CornellNotesView})));
const StudyTricksView = React.lazy(() => import("./StudyTricksView").then(m=>({default:m.StudyTricksView})));
const FlashcardsView = React.lazy(() => import("./FlashcardsView").then(m=>({default:m.FlashcardsView})));
const ExamSimulatorView = React.lazy(() => import("./ExamSimulatorView").then(m=>({default:m.ExamSimulatorView})));
const TutorView = React.lazy(() => import("./TutorView").then(m=>({default:m.TutorView})));
import { SourceExcerptDrawer } from "./SourceExcerptDrawer";
import { useToast } from "./ToastProvider";
import type {
  ActiveTab,
  AnalyticsDTO,
  DocumentSummary,
  RadarTopicPoint,
} from "@/types/study";

const TABS: Array<{
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "cornell", label: "Cornell Notes", icon: FileSpreadsheet },
  { id: "tricks", label: "Study Tricks", icon: Lightbulb },
  { id: "flashcards", label: "Flashcards", icon: Layers },
  { id: "exam", label: "Exam Sim", icon: GraduationCap },
  { id: "tutor", label: "Ask notes", icon: MessageSquareText },
];

const ACTIVE_DOC_KEY = "studypilot-active-doc-id";

export function StudyWorkspace() {
  const { notify } = useToast();

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [analytics, setAnalytics] = useState<AnalyticsDTO | null>(null);
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  // Source excerpt drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerDocId, setDrawerDocId] = useState<string | null>(null);
  const [drawerPage, setDrawerPage] = useState(1);

  // One-click drill weakest topic handoff
  const [drillRequest, setDrillRequest] = useState<{
    documentId: string;
    topicId: string;
    topicName: string;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    const warn = () => notify("Browser storage is full or blocked. Changes will be lost on reload.", "error");
    window.addEventListener("study-storage-full", warn);
    return () => window.removeEventListener("study-storage-full", warn);
  }, [notify]);

  // Initialize theme from localStorage
  useEffect(() => {
    const saved = window.localStorage.getItem("studypilot-theme");
    const prefersDark =
      saved === "dark" ||
      (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setDarkMode(prefersDark);
    document.documentElement.classList.toggle("dark", prefersDark);
  }, []);

  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("studypilot-theme", next ? "dark" : "light");
      return next;
    });
  };

  const selectDoc = useCallback((id: string) => {
    setActiveDocId(id);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ACTIVE_DOC_KEY, id);
    }
  }, []);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await studyFetch("/api/documents");
      const data = await res.json();
      if (!res.ok) throw new Error("Library unavailable");
      const list: DocumentSummary[] = data.documents ?? [];
      setLibraryFailed(false);
      setDocuments(list);
      setActiveDocId((curr) => {
        if (curr && list.some((d) => d.id === curr)) return curr;
        const saved =
          typeof window !== "undefined"
            ? window.localStorage.getItem(ACTIVE_DOC_KEY)
            : null;
        if (saved && list.some((d) => d.id === saved)) return saved;
        return list[0]?.id ?? null;
      });
    } catch {
      setLibraryFailed(true);
      notify("Failed to load document library.", "error");
    } finally {
      setLoadingDocs(false);
    }
  }, [notify]);

  const analyticsReqIdRef = React.useRef(0);

  const fetchAnalytics = useCallback(async (docId: string | null) => {
    const reqId = ++analyticsReqIdRef.current;
    setLoadingAnalytics(true);
    try {
      const url = docId ? `/api/analytics?documentId=${docId}` : "/api/analytics";
      const res = await studyFetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error("Progress unavailable");
      if (reqId === analyticsReqIdRef.current) {
        setAnalytics(data);
      }
    } catch {
      if (reqId === analyticsReqIdRef.current) setAnalytics(null);
    } finally {
      if (reqId === analyticsReqIdRef.current) {
        setLoadingAnalytics(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    if (loadingDocs) return;
    fetchAnalytics(activeDocId);
  }, [loadingDocs, activeDocId, fetchAnalytics]);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  const handleRenameDoc = async (id: string, title: string) => {
    try {
      const res = await studyFetch(`/api/documents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      if (!res.ok) throw new Error("Rename failed.");
      setDocuments((prev) =>
        prev.map((d) => (d.id === id ? { ...d, title } : d))
      );
      notify("Document renamed.", "success");
    } catch {
      notify("Failed to rename document.", "error");
    }
  };

  const handleDeleteDoc = async (id: string) => {
    try {
      const res = await studyFetch(`/api/documents/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      setDocuments((prev) => {
        const next = prev.filter((d) => d.id !== id);
        if (activeDocId === id) {
          const fallback = next[0]?.id ?? null;
          setActiveDocId(fallback);
          if (typeof window !== "undefined") {
            if (fallback) window.localStorage.setItem(ACTIVE_DOC_KEY, fallback);
            else window.localStorage.removeItem(ACTIVE_DOC_KEY);
          }
        }
        return next;
      });
      notify("Document deleted.", "info");
    } catch {
      notify("Failed to delete document.", "error");
    }
  };

  const handleUploaded = async (doc: DocumentSummary) => {
    await fetchDocuments();
    selectDoc(doc.id);
    setActiveTab("cornell");
  };

  const openCitation = (pageNumber: number, docId?: string) => {
    const targetDoc = docId || activeDocId;
    if (!targetDoc) return;
    setDrawerDocId(targetDoc);
    setDrawerPage(pageNumber);
    setDrawerOpen(true);
  };

  const handleDrillWeakestTopic = (topic: RadarTopicPoint) => {
    setDrillRequest({
      documentId: topic.documentId,
      topicId: topic.topicId,
      topicName: topic.fullName,
      nonce: Date.now(),
    });
    setActiveTab("exam");
  };

  const handleOpenStudyTricks = (docId: string) => {
    selectDoc(docId);
    setActiveTab("tricks");
  };

  const refreshAll = () => {
    fetchDocuments();
    fetchAnalytics(activeDocId);
  };

  const drawerDoc = documents.find((d) => d.id === drawerDocId);

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50 dark:bg-slate-950">
      <Sidebar
        documents={documents}
        activeDocId={activeDocId}
        darkMode={darkMode}
        providerLabel={analytics?.provider.activeProvider.toUpperCase() ?? "DEMO"}
        demoMode={analytics?.provider.demoMode ?? true}
        onSelectDoc={selectDoc}
        onOpenUpload={() => setUploadOpen(true)}
        onRenameDoc={handleRenameDoc}
        onDeleteDoc={handleDeleteDoc}
        onToggleTheme={toggleTheme}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="no-print shrink-0 border-b border-slate-200 bg-white px-3 py-2 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 xl:flex-nowrap">
            <div className="flex items-center gap-3 min-w-0 min-h-10">
              <button
                onClick={() => setMobileSidebarOpen(true)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
                aria-label="Open library sidebar"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                  {activeDoc?.title ??
                    (loadingDocs ? "Loading workspace…" : "AI Study Companion")}
                </h2>
                {activeDoc && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activeDoc.pageCount}{" "}
                    {activeDoc.sourceType === "pptx" ? "slide" : "page"}{activeDoc.pageCount === 1 ? "" : "s"} •{" "}
                    {activeDoc.wordCount.toLocaleString()} words •{" "}
                    {activeDoc.topicCount} {activeDoc.topicCount === 1 ? "topic" : "topics"}
                  </p>
                )}
              </div>
            </div>

            <nav className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id} aria-current={active ? "page" : undefined} aria-label={tab.label}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{{dashboard:"Home",cornell:"Notes",tricks:"Tips",flashcards:"Cards",exam:"Exam",tutor:"Ask"}[tab.id]}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        <main key={activeTab} className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-6xl">
            <React.Suspense fallback={<p role="status" className="p-4">Opening study tools…</p>}>
            {loadingDocs ? <p role="status" className="py-5 text-sm">Opening your library…</p> : libraryFailed ? <button onClick={fetchDocuments}>Library unavailable. Retry</button> : documents.length === 0 ? (
              <div className="mx-auto mt-16 max-w-lg rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <Upload className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Upload your first lecture
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Add a PDF, slides or pasted notes to create a study guide and flashcards.
                </p>
                <button
                  onClick={() => setUploadOpen(true)}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  <Upload className="h-4 w-4" />
                  Add material
                </button>
              </div>
            ) : (
              <>
                {activeTab === "dashboard" && !loadingAnalytics && !analytics ? <button onClick={refreshAll}>Could not load progress. Retry</button> : activeTab === "dashboard" && (
                  <DashboardView
                    analytics={analytics}
                    loading={loadingAnalytics}
                    activeDocTitle={activeDoc?.title}
                    onDrillWeakestTopic={handleDrillWeakestTopic}
                    onGoToFlashcards={() => setActiveTab("flashcards")}
                    onOpenCitation={(p) => openCitation(p)}
                  />
                )}

                {activeTab === "cornell" && activeDoc && (
                  <CornellNotesView
                    documentId={activeDoc.id}
                    documentTitle={activeDoc.title}
                    sourceType={activeDoc.sourceType}
                    maxPage={activeDoc.pageCount}
                    onOpenCitation={(p) => openCitation(p)}
                  />
                )}

                {activeTab === "tricks" && activeDoc && (
                  <StudyTricksView
                    documentId={activeDoc.id}
                    documentTitle={activeDoc.title}
                    sourceType={activeDoc.sourceType}
                    onOpenCitation={(p) => openCitation(p)}
                  />
                )}

                {activeTab === "flashcards" && activeDoc && (
                  <FlashcardsView
                    documentId={activeDoc.id}
                    maxPage={activeDoc.pageCount}
                    topics={activeDoc.topics}
                    onOpenCitation={(p) => openCitation(p)}
                    onDataChanged={refreshAll}
                  />
                )}

                {activeTab === "exam" && (
                  <ExamSimulatorView
                    documents={documents}
                    activeDocId={activeDocId}
                    pendingDrillRequest={drillRequest}
                    onDrillConsumed={() => setDrillRequest(null)}
                    onOpenCitation={(p, docId) => openCitation(p, docId)}
                    onOpenStudyTricks={handleOpenStudyTricks}
                    onExamCompleted={refreshAll}
                  />
                )}

                {activeTab === "tutor" && activeDoc && (
                  <TutorView
                    documentId={activeDoc.id}
                    documentTitle={activeDoc.title}
                    sourceType={activeDoc.sourceType}
                    maxPage={activeDoc.pageCount}
                    onOpenCitation={(p) => openCitation(p)}
                  />
                )}
              </>
            )}
            </React.Suspense>
          </div>
        </main>
      </div>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={handleUploaded}
      />

      <SourceExcerptDrawer
        open={drawerOpen}
        documentId={drawerDocId}
        documentTitle={drawerDoc?.title}
        sourceType={drawerDoc?.sourceType}
        initialPageNumber={drawerPage}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
