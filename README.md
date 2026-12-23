# DocSamvaad

A Next.js and TypeScript student workspace with email/password accounts, private PDF libraries, and saved chat history.

- **Notes chat** searches your PDF library with Gemini embeddings and cites the original pages.
- **College FAQ** searches your own handbook and policy documents. Its built-in sample is fictional.
- **Resume matcher** compares a pasted or imported PDF resume with a job description. Resume comparison runs in the browser after text extraction.

## Set up

Use Node.js 22 or newer and a PostgreSQL database that supports pgvector. Create `.env.local` using the names in `.env.example` and fill in your own values.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. Use a connection and role that can create tables and enable the `vector` extension during setup. |
| `BETTER_AUTH_SECRET` | A private random secret of at least 32 characters. |
| `BETTER_AUTH_URL` | The app origin, such as `http://localhost:3000` for local development. Open the app at this same origin. |
| `GEMINI_API_KEY` | Required for indexing documents and searching notes and FAQs. |
| `GEMINI_EMBEDDING_MODEL` | Optional. Defaults to `gemini-embedding-2`. Use the same model for upload and search. If you change models, re-upload existing documents to index them again. |
| `GEMINI_MODEL` | Optional Gemini text generation model. Leave blank to get cited excerpts. |

```sh
npm ci
npm run db:setup
npm run dev
```

Database setup creates the Better Auth and DocSamvaad tables and enables pgvector. It is safe to rerun. If your PostgreSQL provider requires the extension to be enabled in its dashboard, enable it before running setup. Open the configured app URL and create an account.

## What is stored

PostgreSQL saves the original notes and FAQ PDFs, page-level excerpts, 768-dimensional embeddings, and chat turns by account and workspace. Deleting a PDF removes its file and index. Saved answers retain their citation excerpts until you clear the conversation. The most recent imported resume PDF is saved separately. Pasted resume text and job descriptions stay in the browser.

DocSamvaad sends document chunks and questions to Gemini for embedding. If answer generation is configured, it also sends the question and retrieved excerpts to Gemini. PDF uploads support up to 4 MB, 250 pages, and 200,000 extracted characters. Image-only scans need OCR before upload.

Run `npm run typecheck` or `npm run build` to check the app.
