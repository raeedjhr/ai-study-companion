"use client";

import React, { useRef, useState } from "react";
import { studyFetch } from "@/lib/studyApi";
import { X, Upload, FileText, Loader2, ClipboardPaste } from "lucide-react";
import { useToast } from "./ToastProvider";
import type { DocumentSummary } from "@/types/study";

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (doc: DocumentSummary) => void;
}

export function UploadModal({ open, onClose, onUploaded }: UploadModalProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<"file" | "text">("file");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [error,setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const reset = () => {
    setError("");
    setTitle("");
    setFile(null);
    setRawText("");
    setDragging(false);
    setSubmitting(false);
  };

  const handleClose = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const acceptFile = (f: File) => {
    setError("");
    setFile(null);
    if (!f.size || f.size > 20 * 1024 * 1024) {setError("Choose a nonempty file up to 20 MB."); return;}
    const ext = f.name.toLowerCase().split(".").pop() ?? "";
    if (!["pdf", "pptx", "txt", "md"].includes(ext)) {
      setError("Unsupported file type. Please upload .pdf, .pptx, .txt, or .md.");
      return;
    }
    setFile(f);
    if (!title.trim()) {
      setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    try {
      setError("");
      setSubmitting(true);
      let res: Response;

      if (mode === "file") {
        if (!file) {
          setError("Select a lecture file to upload.");
          setSubmitting(false);
          return;
        }
        const formData = new FormData();
        formData.append("file", file);
        if (title.trim()) formData.append("title", title.trim());
        res = await studyFetch("/api/documents", {
          method: "POST",
          body: formData,
        });
      } else {
        if (!title.trim()) {
          setError("Please provide a title for your pasted notes.");
          setSubmitting(false);
          return;
        }
        if (rawText.trim().length < 20) {
          setError("Paste at least 20 characters of lecture notes.");
          setSubmitting(false);
          return;
        }
        res = await studyFetch("/api/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: title.trim(), rawText: rawText.trim() }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      notify(
        `Added "${data.document.title}". Your notes are ready.`,
        "success"
      );
      onUploaded(data.document);
      reset();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setSubmitting(false);
    }
  };

  return (
    <dialog aria-label="Add study material" ref={n=>{if(n && !n.open)n.showModal()}} onCancel={e=>{e.preventDefault();handleClose()}} className="no-print m-auto max-h-[92dvh] w-[min(94vw,36rem)] overflow-auto rounded-xl bg-transparent text-inherit backdrop:bg-black/40">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Add Study Material
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create notes and cards linked to your source.
            </p>
          </div>
          <button
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              aria-pressed={mode === "file"} onClick={() => {setError(""); setMode("file")}}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                mode === "file"
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload File (.pdf / .pptx)
            </button>
            <button
              type="button"
              aria-pressed={mode === "text"} onClick={() => {setError(""); setMode("text")}}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                mode === "text"
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste Raw Notes / Markdown
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Document Title
            </label>
            <input aria-label="Document title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                mode === "file"
                  ? "Optional — defaults to file name"
                  : "e.g., Operating Systems — Virtual Memory"
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {mode === "file" ? (
            <div
              role="button" tabIndex={0} aria-label="Choose file"
              onKeyDown={e=>{if(e.key==="Enter" || e.key===" "){e.preventDefault();fileInputRef.current?.click()}}}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) acceptFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                dragging
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30"
                  : file
                  ? "border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20"
                  : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950/40"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.pptx,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) acceptFile(picked);
                  e.target.value = "";
                }}
              />
              {file ? (
                <>
                  <FileText className="mb-2 h-9 w-9 text-emerald-600 dark:text-emerald-400" />
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {file.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {(file.size / 1024).toFixed(1)} KB • Click to replace
                  </p>
                </>
              ) : (
                <>
                  <Upload className="mb-2 h-9 w-9 text-indigo-500" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Drag & drop your lecture file here
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Supports .pdf (per-page), .pptx (per-slide), .txt, and .md up to 20 MB
                  </p>
                </>
              )}
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Lecture Notes (Markdown headings or `---` split into virtual pages)
              </label>
              <textarea aria-label="Lecture notes"
                rows={8}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`# Topic 1: Paging\nVirtual memory splits process memory into fixed-size pages...\n\n## Topic 2: TLB Caching\nThe Translation Lookaside Buffer caches recent virtual-to-physical mappings...`}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {submitting ? "Creating notes…" : "Create notes"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
