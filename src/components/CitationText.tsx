"use client";

import React from "react";
import { BookOpen } from "lucide-react";
import { parseCitationSegments } from "@/lib/citations";

interface CitationTextProps {
  text: string;
  maxPage?: number;
  onCitationClick?: (pageNumber: number) => void;
  className?: string;
}

/**
 * Renders inline text with bold markdown (**text**) support and turns every
 * `[p. X]` or `[Slide X]` citation into an interactive clickable pill badge.
 */
export function CitationText({
  text,
  maxPage,
  onCitationClick,
  className = "",
}: CitationTextProps) {
  const segments = parseCitationSegments(text, maxPage);

  const renderFormattedText = (chunk: string, keyPrefix: string) => {
    const parts = chunk.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={`${keyPrefix}-b-${i}`} className="font-semibold">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${i}`}>{part}</React.Fragment>;
    });
  };

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          return (
            <React.Fragment key={idx}>
              {renderFormattedText(seg.text, `seg-${idx}`)}
            </React.Fragment>
          );
        }

        const interactive = seg.valid && Boolean(onCitationClick);
        const unitName = seg.kind === "slide" ? "Slide" : "Page";
        return (
          <button
            key={idx}
            type="button"
            disabled={!interactive}
            onClick={() => {
              if (interactive && onCitationClick) {
                onCitationClick(seg.pageNumber);
              }
            }}
            title={
              seg.valid
                ? `View source excerpt from ${unitName} ${seg.pageNumber}`
                : `${unitName} ${seg.pageNumber} is outside this document's range`
            }
            className={`mx-0.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-[11px] font-semibold transition-colors ${
              seg.valid
                ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/70 dark:text-indigo-300 dark:hover:bg-indigo-900/80 cursor-pointer"
                : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 cursor-default"
            }`}
          >
            <BookOpen className="h-2.5 w-2.5" />
            {seg.label}
          </button>
        );
      })}
    </span>
  );
}
