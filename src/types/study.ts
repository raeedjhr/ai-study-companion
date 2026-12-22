export interface TopicSummary {
  id: string;
  name: string;
  masteryScore: number;
}

export interface DocumentSummary {
  id: string;
  subject?: string;
  title: string;
  fileName: string | null;
  sourceType: "pdf" | "pptx" | "text";
  pageCount: number;
  wordCount: number;
  topicCount: number;
  flashcardCount: number;
  dueFlashcardCount: number;
  hasCornellNote: boolean;
  topics: TopicSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface DocumentPageDTO {
  id: string;
  documentId: string;
  pageNumber: number;
  content: string;
  wordCount: number;
}

export interface TopicDetail {
  id: string;
  name: string;
  description: string;
  masteryScore: number;
  sourcePages: number[];
}

export interface DocumentDetail {
  id: string;
  subject?: string;
  title: string;
  fileName: string | null;
  sourceType: "pdf" | "pptx" | "text";
  pageCount: number;
  wordCount: number;
  pages: DocumentPageDTO[];
  topics: TopicDetail[];
  hasCornellNote: boolean;
  flashcardCount: number;
  chatCount: number;
}

export interface CornellCue {
  question: string;
  tag: string;
  pageNumber: number;
}

export interface CornellNoteSection {
  heading: string;
  bullets: string[];
}

export interface CornellNoteDTO {
  id: string;
  documentId: string;
  cues: CornellCue[];
  notes: CornellNoteSection[];
  summary: string;
  updatedAt: string;
}

export interface FlashcardDTO {
  id: string;
  documentId: string;
  topicId: string | null;
  front: string;
  back: string;
  pageNumber: number;
  repetitions: number;
  interval: number;
  easeFactor: number;
  nextReviewDate: string;
  lastReviewedAt: string | null;
  totalReviews: number;
  correctReviews: number;
  isDue: boolean;
  topic: { id: string; name: string } | null;
  document: { id: string; title: string; pageCount: number };
}

export interface ExamQuestionDTO {
  id: string;
  documentId: string;
  documentTitle: string;
  topicId: string | null;
  topicName: string;
  orderIndex: number;
  type: "mcq" | "short_answer";
  difficulty: "easy" | "medium" | "hard";
  prompt: string;
  options: string[] | null;
  pageNumber: number;
  userAnswer: string | null;
  isFlagged: boolean;
  isCorrect: boolean | null;
  score: number | null;
  aiFeedback: string | null;
  correctAnswer?: string | null;
  rubric?: string | null;
  explanation?: string | null;
}

export interface ExamAttemptDTO {
  id: string;
  title: string;
  mode: "timed" | "adaptive";
  documentIds: string[];
  documentTitles?: string[];
  focusTopicId: string | null;
  questionCount: number;
  durationSeconds: number;
  remainingSeconds: number | null;
  status: "in_progress" | "completed";
  scorePercent: number | null;
  correctCount: number;
  currentDifficulty: "easy" | "medium" | "hard";
  startedAt: string;
  completedAt: string | null;
  questions?: ExamQuestionDTO[];
}

export interface RadarTopicPoint {
  topicId: string;
  documentId: string;
  documentTitle: string;
  topic: string;
  fullName: string;
  description: string;
  mastery: number;
  quizAccuracy: number | null;
  quizAttempts: number;
  flashcardCount: number;
  dueCount: number;
  sourcePages: number[];
}

export interface ScoreTrendPoint {
  index: number;
  id: string;
  label: string;
  title: string;
  score: number;
  mode: string;
}

export interface AnalyticsDTO {
  kpis: {
    dueFlashcards: number;
    totalFlashcards: number;
    averageExamScore: number | null;
    completedExamsCount: number;
    studyStreak: number;
    weakestTopic: RadarTopicPoint | null;
  };
  radarData: RadarTopicPoint[];
  scoreTrend: ScoreTrendPoint[];
  provider: {
    configuredProvider: string;
    activeProvider: string;
    demoMode: boolean;
    model: string;
  };
}

export interface ChatMessageDTO {
  id: string;
  documentId: string;
  role: "user" | "assistant";
  content: string;
  citedPages: number[];
  covered?: boolean;
  createdAt: string;
}

export type ActiveTab = "dashboard" | "cornell" | "flashcards" | "exam" | "tutor";
