import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";



export const metadata: Metadata = {
  icons: {icon:"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%233738a2'/%3E%3Cpath d='M6 9h9v15H6zM17 9h9v15h-9z' fill='white'/%3E%3C/svg%3E"},
  title: "AI Study Companion & Exam Simulator",
  description:
    "Transform lecture PDFs, PowerPoint slides, and raw notes into Cornell Notes, SM-2 spaced-repetition flashcards, adaptive mock exams, weak-topic radar analytics, and a strictly page-cited AI Tutor.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
