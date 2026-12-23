# AI Study Companion & Exam Simulator (StudyPilot AI)

**Live Demo (Free GitHub Pages):** [https://raeedjhr.github.io/ai-study-companion/](https://raeedjhr.github.io/ai-study-companion/)

A full-stack Next.js study workspace that transforms lecture PDFs, PowerPoint slides (`.pptx`), and pasted Markdown/raw notes into an interactive, page-cited learning environment.

> **Deployment Modes:**
> - **GitHub Pages** runs locally in the browser with the Semester 5 library (ISP610, ISP611, ISP640, ITT569 and STA416). Choose Add material for PDF, PPTX, text, Markdown or pasted notes. Ask notes uses local retrieval and page references. It does not call a live language model. Progress is stored in this browser. Unsubmitted exam drafts use tab session storage, and the countdown continues when you switch views.
> - **Full-Stack Server Mode** (local / Railway / Render): Uses Next.js Route Handlers + Prisma + SQLite + server-side `pdf-parse` + optional live OpenAI/Gemini AI providers.

Built with **Next.js (App Router)**, **TypeScript (strict mode)**, **Tailwind CSS**, **Prisma + SQLite**, **Recharts**, and **Vitest**.

---

## Core Features

1. **Document Upload & Page-Indexed Ingestion**
   - Drag-and-drop upload for `.pdf` (per-page extraction via `pdf-parse`), `.pptx` (per-slide XML extraction via `jszip`), `.txt`, `.md`, or raw pasted notes.
   - Strictly preserves exact `pageNumber: 1..N` indexing in SQLite (`DocumentPage`). For pasted notes, splits cleanly on page markers (`---`), Markdown headings (`#`, `##`, `###`), or paragraph boundaries.
   - Document library sidebar with switching, inline renaming, deletion, word/page counts, and due flashcard badges.

2. **Cornell Notes Generator**
   - Structured 3-zone Cornell study sheet per document:
     - **Cue Column** (recall questions, definitions, exam triggers with page badges)
     - **Notes Column** (bulleted notes with clickable inline `[p. X]` citations)
     - **Summary Section** (concise synthesis at the bottom)
   - Inline editing and persistence, regeneration, Markdown export (`.md`), and print-friendly PDF stylesheet (`window.print()`).

3. **Spaced-Repetition Flashcards (SuperMemo-2 / SM-2)**
   - Dedicated pure implementation in `src/lib/sm2.ts`.
   - Tracks `repetitions`, `interval` (days), `easeFactor` (initial `2.5`, strict floor `1.3`), and `nextReviewDate`.
   - Interactive 3D flip deck with keyboard shortcuts (`Space` to flip, `1`–`4` to rate **Again (1)**, **Hard (3)**, **Good (4)**, **Easy (5)**), due-today queue, manual CRUD, auto-generation, and clickable source `[p. X]` badges.

4. **Timed Mock Exam & Adaptive Quiz Engine**
   - Multi-document exam setup with **Timed Mock Exam** vs **Adaptive Practice** modes, question counts (`5` / `10` / `20`), timer duration, and optional focus topic.
   - Mix of **Multiple Choice (MCQ)** and **Short Answer** (graded against a rubric with feedback and citations).
   - Pure adaptive logic in `src/lib/adaptive.ts`: inverse-mastery weighting toward weak topics and rolling accuracy streak difficulty stepping (`easy` ↔ `medium` ↔ `hard`).
   - Countdown timer with auto-submit on timeout, question navigator palette (answered / flagged / unanswered), instant checks in adaptive mode, and a post-exam review screen with clickable `[p. X]` citations.

5. **Weak-Topic Radar Chart & Mastery Analytics**
   - Automatically extracts 5–8 core topics per document.
   - Computes a `0–100%` topic mastery score combining **65% quiz accuracy** and **35% SM-2 flashcard retention**.
   - Interactive **Recharts Weak-Topic Radar Chart**, exam score trend `AreaChart`, KPI cards (Due Flashcards, Average Exam Score, Study Streak, Weakest Topic), and a one-click **"Drill Weakest Topic"** button.

6. **Strictly Grounded AI Tutor with Clickable Page Citations**
   - Okapi BM25 retrieval (`src/lib/chunker.ts`) selects the most relevant indexed pages before answering.
   - Every factual claim cites exact pages in `[p. X]` format; off-topic questions are explicitly rejected as not covered in the uploaded material.
   - Clicking any `[p. X]` pill anywhere in the app (Tutor, Cornell Notes, Flashcards, Exam Review, Dashboard) opens the **Source Excerpt Slide-Over Drawer** showing Page X with phrase highlighting and Prev/Next navigation.

---

## Architecture

```mermaid
flowchart LR
    U[Browser UI<br/>Next.js App Router + Tailwind + Recharts] --> API[Next.js Route Handlers<br/>zod-validated REST API]
    API --> PARSE[parser.ts & chunker.ts<br/>PDF / PPTX / MD -> Page 1..N + BM25]
    API --> AI[ai.ts<br/>OpenAI / Gemini / Demo Mode]
    API --> SM2[sm2.ts<br/>Pure SM-2 Engine]
    API --> ADAPT[adaptive.ts<br/>Weak-Topic Weights & Difficulty]
    API --> CITE[citations.ts<br/>Strict p. X Validation]
    API --> DB[(SQLite via Prisma ORM<br/>8 relational models)]
```

---

## How Key Algorithms Work

### SuperMemo-2 (SM-2) — `src/lib/sm2.ts`
Ratings map to SM-2 quality scores: **Again → 1**, **Hard → 3**, **Good → 4**, **Easy → 5**.
- If quality `< 3` (**Again**): `repetitions = 0`, `interval = 1` day.
- If quality `>= 3`:
  - `repetitions === 0` → `interval = 1` day
  - `repetitions === 1` → `interval = 6` days
  - `repetitions >= 2` → `interval = round(interval * easeFactor)`
  - Increment `repetitions += 1`.
- Ease factor update:
  `EF' = max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))`

### Page-Citation Grounding — `src/lib/chunker.ts`, `src/lib/citations.ts`, `src/lib/ai.ts`
- Uploaded documents are stored per page in `DocumentPage` (`@@unique([documentId, pageNumber])`).
- When retrieving context, `chunkDocumentPages()` never merges text across page boundaries.
- `rankPagesByQuery()` ranks candidate pages via Okapi BM25 with stopword filtering. If no page clears the lexical relevance threshold, the AI Tutor explicitly declines rather than hallucinating.
- `extractCitations()` and `parseCitationSegments()` parse `[p. X]`, `[p. X, Y]`, `[p. X-Y]`, and `[Page X]` formats and validate every page against `1..pageCount`.

---

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template
cp .env.example .env

# 3. Create SQLite database & run migrations
npx prisma migrate dev

# 4. Seed realistic 8-page CS229 Machine Learning lecture, notes, flashcards & exam history
npx prisma db seed

# 5. Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The workspace launches immediately populated with the seeded **Introduction to Machine Learning (CS229 Notes)** lecture (8 pages, 7 topics, Cornell Notes, 12 SM-2 flashcards with 6 due today, 2 past exam attempts, and a starter AI Tutor conversation).

---

## Environment Variables (`.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | `file:./dev.db` | Local SQLite database path |
| `AI_PROVIDER` | `demo` | `demo`, `openai`, or `gemini` |
| `OPENAI_API_KEY` | `""` | Required when `AI_PROVIDER=openai` |
| `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model name |
| `GEMINI_API_KEY` | `""` | Required when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model name |

> **Demo/Fallback Mode:** Leave `AI_PROVIDER="demo"` (or omit API keys) to evaluate every feature locally without external API credentials. All Demo Mode generators read directly from your uploaded document's actual page-indexed text.

---

## Testing & Verification

```bash
# Run Vitest unit tests (sm2, adaptive, citations, chunker)
npm test

# Type-check & lint
npm run typecheck
npm run lint

# Production build
npm run build
```

---

## License

MIT
