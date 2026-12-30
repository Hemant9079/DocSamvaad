# DocSamvaad

[Open DocSamvaad](https://doc-samvaad.vercel.app/) · [Feature guide](#feature-guide) · [Platform comparison](#how-docsamvaad-compares) · [Local setup](#local-setup) · [Deployment and maintenance](#deployment-and-maintenance)

DocSamvaad brings PDF study tools and CV preparation into one account. A student can check an explanation against a lecture page, practise it with a quiz, then use a saved CV to prepare an application for a specific role.

The two workflows share a useful habit. In **Notes**, you can check the source behind an answer. In **Matcher** and **CV Editor**, you can check the evidence behind a skill score and review every proposed change before applying it.

## Try it in five minutes

1. Create an account or sign in. Open [Notes](https://doc-samvaad.vercel.app/notes) and select **Try a sample document** to load *Learning and Memory* without uploading a personal file.
2. Ask “What is active recall?” Follow up with “Give me two examples.” Open a source reference to check the answer. The sample supplies text and page references. Uploaded PDFs also support page previews.
3. Open **Study** and choose **New flashcards** or **New quiz**. Use the same source selection to practise a topic you just asked about.
4. Open [Matcher](https://doc-samvaad.vercel.app/resume), paste a resume and a job description, and inspect **How was this calculated?** Use the evidence to decide which skills you can honestly add.
5. Open [CV Editor](https://doc-samvaad.vercel.app/editor). Choose a starter template or import a CV. Ask the assistant for one specific change, review it, then save or export the result.
6. Open [History](https://doc-samvaad.vercel.app/history) to find saved CVs, notes, chat activity and study sets. Select your initials and **Daily limits** to check the remaining AI allowance.

## How DocSamvaad compares

These examples compare workflows. Each platform has its own strengths, and their features can change.

| Platform | What it offers | How DocSamvaad approaches the task |
| --- | --- | --- |
| [Gemini Notebook](https://support.google.com/gemininotebook/answer/16179559?hl=en) | Source-based conversations with citations and source selection. | Notes connects PDF questions to page previews and study sets. The same account also holds CVs and application tools. The CV assistant searches saved resumes separately from study PDFs. |
| [Jobscan](https://www.jobscan.co/jobscan-tutorial) | Resume scans, job-specific matching and applicant tracking system (ATS) guidance. | Matcher calculates a visible skill-coverage score in the browser. You can inspect the points for each requirement, confirm which skills you know and take the result straight into a LaTeX CV. |
| [Overleaf](https://docs.overleaf.com/getting-started/how-do-i-use-overleaf) | Collaborative LaTeX authoring with code and visual editors and server-side compilation. | CV Editor focuses on resume imports, targeted edits, review and version recovery. It provides a browser preview and sends LaTeX to Overleaf when you need a full compile or collaborative editing. |

The practical difference is the handoff between tasks. For example, a student can keep a general CV in History, compare it with an internship description, review a tailored copy and restore the earlier version for a different application.

## Feature guide

### Notes and PDF chat

| Feature | How to use it and why it helps |
| --- | --- |
| PDF library | Upload or drag a PDF into **Sources**. Rename it to match your course, preview it, or remove it when you no longer need it. Duplicate uploads are detected by file content. |
| Scanned pages | With OCR configured, the app reads pages that lack a text layer and keeps the original page numbers. This makes a scanned handout searchable alongside digital notes. |
| Source selection | Check one or more PDFs to limit questions and study sets to those files. Choose **Search all** to compare material across the library. |
| Hybrid search | The app combines meaning-based search with PostgreSQL full-text search. A question can find a paraphrased idea or an exact technical term. Keyword search can continue if embeddings are temporarily unavailable. |
| Follow-up questions | Recent conversation helps interpret questions such as “How does that differ from spaced repetition?” When needed, the app rewrites the question for retrieval. |
| Streaming answers | Answers appear as they arrive. The app checks citation numbers against retrieved passages before saving an answer. When evidence is insufficient, it asks you to use the PDF content. |
| Source verification | Open a reference to inspect its excerpt and, for an uploaded PDF, the cited page. This helps you check definitions, numbers and context before using an answer. |
| Conversation tools | Copy an answer, bookmark it in History, export the conversation as Markdown, or clear the chat. Clearing the conversation leaves the source library available. |
| Reindexing | Reindex a document after changing the embedding model or enabling OCR. This rebuilds its searchable passages from the stored source. |

Press **Ctrl+K** or **Cmd+K** to focus the Notes composer. On smaller screens, use **Sources** to switch between the library and the conversation.

### Study tools

Open **Notes → Study**. The selected PDFs determine which material the generator uses. Each item links back to supporting evidence.

- **Flashcards** request eight question-and-answer pairs. Try answering before revealing the back. Use the source link to check an uncertain answer.
- **Spaced repetition** records your rating and next review date in the current browser. **Again** returns the card to the first stage, **Good** advances one stage and **Easy** advances two. The intervals are 0, 1, 3, 7 and 14 days. The progress bar counts cards at stage two or higher as mastered.
- **Practice quizzes** request five multiple-choice questions with four options each. After answering, you see the correct choice, an explanation and a citation. Finish the set to see your score, then use **Retake quiz** to practise again.
- **Saved study sets** are available through your account. You can reopen or delete a set. The generator may return fewer items when the evidence cannot support the requested number.

### Resume Matcher

Use **Inputs** to paste resume text, upload a PDF or import LaTeX. Add the job description and inspect the results. The basic comparison runs in your browser, so you can revise the text and check the score without an AI review.

**How skill coverage works**

The matcher recognizes a vocabulary of skills, phrases and aliases. It groups alternatives such as “Python or Java” into one requirement. It treats unlabeled skills as required and recognizes headings such as *Preferred* and *Nice to have*.

| Requirement | Full match | Related evidence | Missing |
| --- | ---: | ---: | ---: |
| Required | 2 | 1 | 0 |
| Preferred | 1 | 0.5 | 0 |

The score is the earned points divided by the available points, rounded to the nearest whole percent. If the matcher recognizes no requirements, it leaves the score uncalculated.

For example, a job asks for **Python or Java** and **SQL**, with **Docker** preferred. A CV listing Python and PostgreSQL earns 2 points for the language, 1 for related SQL evidence and 0 for Docker. That is **3 out of 5 points, or 60%**.

Open **How was this calculated?** to inspect the evidence and weight for every row. Use the score to assess recognized skills. Review experience, education, seniority and other hiring criteria separately.

**From a match to a tailored CV**

1. Review matched, partial and missing skills. Required gaps appear separately from preferred ones, so you can prioritize the most relevant changes.
2. Optionally request **AI review** for strengths, gaps, suggested rewrites and interview questions. Check the suggestions against your actual experience.
3. Pick skills you genuinely know or add a custom keyword. Inspect the planned Skills placement, including existing categories and proposed new rows.
4. Confirm the skills and review the proposed additions individually. Regenerate the CV with the selected changes and inspect the result. When an editable template already exists, the matcher can add skills locally.
5. Check the updated coverage, edit the LaTeX, adjust styling and export the application copy. The match history helps you revisit recent comparisons.

### CV Editor

| Feature | Practical use |
| --- | --- |
| Starter templates | Choose **Classic**, **Modern** or **Compact**. Replace sample content with your details. This gives you a working structure before learning LaTeX. |
| PDF import | Convert a readable resume into editable sections. The app uses available PDF measurements, colors and links to approximate the original design. Check the extracted facts and layout before exporting. |
| LaTeX editing | Paste code or import a `.tex` file up to 100 KB. Use line numbers, bold and italic controls, and code undo/redo. **Recompile** refreshes the preview and syncs supported edits. |
| Layout controls | Adjust accent color, font, size, alignment and spacing. Use compact spacing and the scaled preview to check whether the content fits the page. |
| Custom LaTeX | Preserve the source and inspect a best-effort preview. Use **Overleaf** for full LaTeX compilation, especially for custom macros and packages. |
| Export | Download PDF or DOCX from a structured CV, or save the LaTeX source as `.tex`. You can also copy the source or open it in Overleaf. For custom source, use the `.tex` export when structured output is unavailable. |

### AI assistant and review

Open **Assistant** in the CV Editor or Matcher. Give a specific instruction such as “Add a bullet to my first project describing the search feature I built.” You can follow up with a request to polish the wording.

- **Prompt hints and autocomplete** help you discover supported commands. Press **Tab** to accept a suggestion, **Enter** to send and **Shift+Enter** for a new line.
- **Targeted edits** cover summaries, contact details, skills, education, projects, experience, bullets, links and section order. You can also request emphasis, spacing, colors, a file rename, export or saving to History.
- **Quick edits** handle supported commands locally, including common style changes and exact corrections. These can work even when the daily AI edit allowance is exhausted.
- **Saved CV lookup** uses relevant resume excerpts from History when requested or enabled. Ask for a fact from an earlier CV and check its source before reusing it. The assistant excludes Notes PDFs from this lookup.
- **Validation** checks proposed changes against the original CV, the request and applicable saved evidence. It can reject an unsupported claim, an ambiguous target, an unrelated change or an unsafe LaTeX edit.
- **Review changes** shows before and after values. Accept or reject individual rows, select all, or discard the proposal. Applying a subset keeps the other fields intact.
- **Undo and Redo** restore the previous or next reviewed CV state. Use them to compare alternatives without spending another AI edit.

### Daily limits

Open your initials → **Daily limits**. The panel shows the remaining count, the total and the reset time in your local time zone. Reopen it to refresh. The server starts a new daily window at **00:00 UTC**.

| Allowance | Default per account | When it counts |
| --- | ---: | --- |
| AI edits | 35 | Applying at least one change from a validated AI proposal counts once. Partial acceptance still counts as one edit. |
| Resume regenerations | 10 | A validated request to the LaTeX conversion or regeneration endpoint uses one request, including structured conversion. |
| Prompt suggestions | 120 | An eligible server autocomplete request uses one suggestion. Cached or local suggestions can avoid a server request. |

Rejected proposals, discarded reviews, supported quick edits, Undo and Redo use no additional AI edits. Undo leaves the original charge in place. The server checks the allowance again at Apply and handles repeated confirmations for the same proposal without charging twice. Proposal IDs expire after 24 hours.

At zero AI edits, the server returns HTTP 429 for a new AI edit. You can still use supported quick edits and edit the source manually. Separate short-term request limits also apply, including 24 assistant requests per ten-minute window.

### History, versions and feedback

- **History** groups activity by local date. Search or filter saved CVs, personal Markdown notes, bookmarked answers, recent conversations and study sets. Edit notes, rename saved CVs, copy content, delete items or re-export a saved CV.
- **Versions** keeps the latest 20 distinct CV snapshots per account across Matcher and CV Editor. Wait for **Saved**, then compare versions and restore one. Recompile manual edits to sync them. The snapshots include CV content, style and filename. Uploads and job descriptions are separate.
- **Feedback** lets you rate a match or edit as Accurate, Partly accurate or Incorrect. Choose a predefined issue such as a missed skill, wrong priority, changed fact or excessive edit. A revised rating replaces the earlier one. Feedback is optional and does not automatically train a model.

### Accounts and data

Email and password authentication uses Better Auth. **Keep me signed in** lets the session persist across browser restarts for up to four hours. The workspace supports light and dark themes, responsive layouts and direct links to Notes, Study, Matcher, CV Editor and History.

| Location | What it holds |
| --- | --- |
| PostgreSQL | Account data, original Notes PDFs, page excerpts, embeddings, chat turns, study sets, the latest imported resume PDF and extracted text, History, CV versions, quota records and optional ratings. |
| Browser | Theme preference, job-description draft, LaTeX draft and filename, style settings, the five most recent matches and flashcard progress. Quiz answers are held in the active study view. |
| AI and OCR services | The configured services receive the inputs needed for each requested operation. See [Provider behavior](#provider-behavior) below. |

Deleting a PDF removes its file and search index. Existing answers can retain citation excerpts until you clear the conversation. Removing a resume upload leaves saved CV versions available. **Delete Account** requires your current password and permanently removes account-linked data. Browser drafts and downloaded files are separate from the account.

## Provider behavior

- **Gemini embeddings** index PDF passages and search questions using 768-dimensional vectors. PostgreSQL stores the vectors and searchable text. A lexical fallback covers temporary embedding failures during retrieval.
- **Gemini generation** receives the question, relevant excerpts and recent conversation for Notes Chat. Study generation and optional AI resume review require a Gemini text model. Resume conversion can include the uploaded PDF. AI editing can send CV text, instructions, job context and relevant saved excerpts.
- **Groq fallback** supports Notes answers, eligible text-based assistant requests and autocomplete. Notes can try Groq after Gemini streaming attempts fail before emitting text. A partial Gemini stream is not restarted on another provider. Gemini remains necessary for indexing.
- **Contact handling** replaces recognized email addresses, phone numbers and GitHub or LinkedIn profile URLs in Groq user prompts with placeholders. The app restores them in the response, including when a placeholder spans streamed chunks. This is targeted masking, so other personal details can still be present.
- **Citation handling** accepts numeric references such as `[1]` and normalizes `【1】` to the same form. The final answer must cite available evidence. Check the cited page for factual accuracy.
- **OCR** sends the PDF and the requested page numbers to the configured OCR service when pages lack extractable text. Overleaf export sends the LaTeX source to Overleaf when you choose that action.

## Local setup

The app uses Next.js App Router, React, TypeScript, Better Auth, PostgreSQL with pgvector, and unpdf for PDF reading. The optional OCR worker uses Python, PyMuPDF and Tesseract.

### Requirements

- Node.js 22 or newer with npm.
- PostgreSQL with the `vector` extension available. The setup role needs permission to create tables and indexes. Enable pgvector in the provider dashboard first if the role cannot create extensions.
- A Gemini API key for indexing and a supported text model for generation. Groq and the OCR worker are optional.

### Configure the environment

Copy [`.env.example`](.env.example) to `.env.local` and fill in the values. Keep credentials private. Use a separate development database for local testing.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. |
| `BETTER_AUTH_SECRET` | Private random secret of at least 32 characters. |
| `BETTER_AUTH_URL` | Exact application origin, such as `http://localhost:3000`. Use that origin in the browser. |
| `GEMINI_API_KEY` | Enables embeddings and Gemini generation. |
| `GEMINI_EMBEDDING_MODEL` | Defaults to `gemini-embedding-2`. Reindex existing documents after a model change. |
| `GEMINI_MODEL` | A text model available to your Gemini account. Required for study sets and AI resume reviews. |
| `GROQ_API_KEY` | Enables supported Groq fallback paths. |
| `GROQ_MODEL` | Defaults to `openai/gpt-oss-120b`. Choose a model available to your key. |
| `AI_ASSISTANT_DAILY_LIMIT` | Applied AI proposals per UTC day. Default 35. |
| `RESUME_LATEX_DAILY_LIMIT` | Server conversion and regeneration requests per UTC day. Default 10. |
| `AI_SUGGEST_DAILY_LIMIT` | Server autocomplete requests per UTC day. Default 120. |
| `OCR_SERVICE_URL` | Optional OCR endpoint, including the `/ocr` path. |
| `OCR_SERVICE_TOKEN` | Shared private token for the app and OCR worker. |

### Install and run

From the repository root, after configuring `.env.local`:

```sh
npm ci
npm run db:setup
npm run dev
```

Open the configured origin and create a test account. Database setup runs the Better Auth migrations, applies [the application schema](db/schema.sql) and installs [resume feedback](db/resume-feedback.sql). Rerun setup when upgrading an older database to add missing tables, columns and indexes.

### File limits and scanned PDFs

PDF uploads support up to **4 MB**, **250 pages** and **200,000 extracted characters** per file. Split a larger document before uploading it. A PDF with no readable text requires OCR. For a mixed PDF, the app can index readable pages and report skipped scans when OCR is unavailable.

To run the optional OCR service locally, first set `OCR_SERVICE_TOKEN` in the terminal environment. Use the same value in `.env.local` and set `OCR_SERVICE_URL=http://127.0.0.1:8080/ocr`.

```sh
docker build -t docsamvaad-ocr ./ocr
docker run --rm -p 127.0.0.1:8080:8080 --env OCR_SERVICE_TOKEN docsamvaad-ocr
```

Restart Next.js after changing the configuration. Check `http://127.0.0.1:8080/health` for the worker status, language and page limit.

The [worker](ocr/worker.py) defaults to English and 20 scanned pages per request. Set `MAX_SCAN_PAGES` between 1 and 60 on the worker to adjust the limit. For Hindi and English, add `tesseract-ocr-hin` to the packages in [the Dockerfile](ocr/Dockerfile), rebuild and run with `OCR_LANGUAGE=hin+eng`.

## Deployment and maintenance

### Checks

```sh
npm run typecheck
npm test
npm run build
npm start
```

The tests cover study logic, LaTeX, resume parsing and validation, review, feedback and provider fallback. To exercise account isolation and CV version retention, run the following separately with a local development server on port 3000 and a disposable local database. It creates and deletes test accounts.

```sh
node --test tests/resume-versions.local.mjs
```

### Vercel

1. Configure the production environment variables and set `BETTER_AUTH_URL` to the public origin. Keep preview deployments on a separate database.
2. Run `npm run db:setup` against the intended database before the first deployment. The [production build script](scripts/ensure-resume-versions.mjs) verifies the CV version table and applies the feedback schema on Vercel production builds.
3. If using OCR, deploy the container separately and configure its HTTPS endpoint and matching token. Redeploy after changing environment variables.
4. Verify the active deployment and test the main workflows with a disposable account. Check a cited PDF answer, a saved CV and the daily count before and after discarding and applying a proposal.

### Operator notes

- **Feedback reporting** uses [the weekly SQL report](db/resume-feedback-report.sql). It groups current ratings by UTC week, revision, context and reason. Match bands are below 40%, 40–74% and 75% or above. Treat voluntary ratings as signals for regression testing.
- **Feedback privacy** limits submissions to predefined ratings and reasons with account and result identifiers. The feedback table excludes CV text, job descriptions, prompts and free-form comments.
- **History limits** allow up to 150 saved items per account. The History view loads the latest 100 saved items, 40 chat turns and 30 study sets.
- **Code map** starts with [the workspace](app/workspace.tsx), [API routes](app/api/), [retrieval and storage](lib/workspace-db.ts), [skill scoring](lib/study.ts), [CV safeguards](lib/resume-accuracy.ts), [review logic](lib/resume-review.ts) and [quota accounting](lib/rate-limit.ts).
