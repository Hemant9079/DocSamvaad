# DocSamvaad

A Next.js and TypeScript student workspace with email/password accounts, private PDF libraries, and saved chat history.

- **Notes chat** searches your PDF library with hybrid Gemini + PostgreSQL full-text retrieval, streams cited Markdown answers, supports follow-up questions, lets you filter by specific PDFs, preview cited pages in-app, and generate **flashcards** & **practice quizzes** with local spaced-repetition tracking.
- **Resume matcher** compares a pasted or imported PDF resume with a job description offline in your browser (with alias, stemming, phrase, and must-have vs nice-to-have matching), plus an optional **AI review** button powered by Gemini.
- **CV Editor** provides an Overleaf-style split editor to upload any CV PDF or paste LaTeX, edit code or chat with the AI Agent, preview page-fitted output, and export PDF, DOCX, or `.tex`.
- **History** saves tailored CVs (with PDF/DOCX/`.tex`/Overleaf re-export), personal Markdown notes, and bookmarked chat answers to your PostgreSQL account so you can access them from any device.

## Set up

Use Node.js 22 or newer and a PostgreSQL database that supports pgvector. Create `.env.local` using the names in `.env.example` and fill in your own values.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Use a connection and role that can create tables and enable the `vector` extension during setup. |
| `BETTER_AUTH_SECRET` | A private random secret of at least 32 characters. |
| `BETTER_AUTH_URL` | The app origin, such as `http://localhost:3000` for local development. Open the app at this same origin. |
| `GEMINI_API_KEY` | Required for indexing documents and searching notes. |
| `GEMINI_EMBEDDING_MODEL` | Optional. Defaults to `gemini-embedding-2`. Use the same model for upload and search. If you change models, re-upload existing documents to index them again. |
| `GEMINI_MODEL` | Optional Gemini text generation model (e.g. `gemini-3.8-flash`). Leave blank to get cited excerpts. |

```sh
npm ci
npm run db:setup
npm run dev
```

Database setup creates the Better Auth and DocSamvaad tables and enables pgvector. It is safe to rerun. If your PostgreSQL provider requires the extension to be enabled in its dashboard, enable it before running setup. Open the configured app URL and create an account.

## What is stored

PostgreSQL saves the original notes PDFs, page-level excerpts, 768-dimensional embeddings, and chat turns by account and workspace. Deleting a PDF removes its file and index. Saved answers retain their citation excerpts until you clear the conversation. The most recent imported resume PDF is saved separately. Pasted resume text and job descriptions stay in the browser.

DocSamvaad sends document chunks and questions to Gemini for embedding. If answer generation is configured, it also sends the question and retrieved excerpts to Gemini. PDF uploads support up to 4 MB, 250 pages, and 200,000 extracted characters. Image-only pages can be indexed when the OCR service is configured.

## Resume feedback

Feedback is optional and sent only on submission. The account ID and random result ID identify one rating per result. A revision replaces that rating. Account deletion removes feedback. The feedback endpoint accepts only predefined choices and context categories. It stores no resume, job description, prompt or free text.

Database setup and the Vercel production build apply `db/resume-feedback.sql`. Operators can run `db/resume-feedback-report.sql` privately for weekly counts grouped by category and reason. Match bands are below 40%, 40–74%, and 75% or above. Unscored comparisons and AI reviews have separate categories. Weeks reflect the last submission time in UTC.

Use frequent issues to prioritize anonymized regression cases. Voluntary feedback does not measure overall accuracy or automatically train a model.

## CV versions

Apply the `resume_versions` table definition in `db/schema.sql` to the target PostgreSQL database before deploying the version API. New installations get the table through `npm run db:setup`.

The CV Editor and Resume Matcher share the latest 20 versions per account. Wait for **Saved** before refreshing. Open **Versions** to compare copies and restore the selected one. Manual source edits enter history after recompilation. Only CV content, style and filename are versioned. Uploaded PDFs and job descriptions are separate. Removing an upload does not erase versions. Account deletion removes the version history.

With the local development server on port 3000 and a local test database, run `node --test tests/resume-versions.local.mjs` to exercise retention and account isolation with temporary users.

Run `npm run typecheck`, `npm test`, or `npm run build` to check the app. If upgrading from an older schema, rerun `npm run db:setup` to add the GIN/HNSW indexes, `content_hash`, `study_deck`, and `api_rate_limit` tables safely.


## Scanned PDF OCR

DocSamvaad uses Python, PyMuPDF, and Tesseract to read pages without a text layer. PDF chat indexes the recognized text under its original page number. Citation links open the original uploaded PDF.

Build and run the OCR service from the repository root:

```sh
docker build -t docsamvaad-ocr ./ocr
docker run --rm -p 127.0.0.1:8080:8080 --env OCR_SERVICE_TOKEN docsamvaad-ocr
```

Set a private random `OCR_SERVICE_TOKEN` in the environment before starting the container. In your local `.env.local`, set the same `OCR_SERVICE_TOKEN` and set `OCR_SERVICE_URL=http://127.0.0.1:8080/ocr`. Restart Next.js after saving the settings.

For Vercel, deploy the `ocr/` container separately and add its HTTPS `/ocr` URL and shared token to the Vercel project's production environment. Redeploy Next.js. The OCR service receives the uploaded PDF and returns text for the requested pages.

The container includes English recognition and a `GET /health` endpoint. To enable Hindi + English OCR without paid tools, install `tesseract-ocr-hin` in `ocr/Dockerfile` and set `OCR_LANGUAGE=hin+eng`. Each upload can request OCR for up to `MAX_SCAN_PAGES` scanned pages (default `20`). Split larger scans before uploading. When OCR is unavailable, PDFs that already have extractable text can still be indexed using that text and DocSamvaad will report which pages were skipped.
