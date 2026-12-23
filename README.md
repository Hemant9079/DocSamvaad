# DocSamvaad

A Next.js App Router and TypeScript workspace for studying from PDFs, looking up college information, and comparing resumes with job descriptions.

- **Notes chat** searches text in uploaded PDFs and returns excerpts with the original page numbers. Open a citation to read its excerpt or jump to the page in the uploaded PDF.
- **College FAQ** searches its own collection of uploaded handbooks and policy PDFs. The built-in sample is fictional.
- **Resume matcher** compares keywords in a pasted or imported PDF resume against a pasted job description. The score measures overlap among the selected job terms.

## Run locally

Use Node.js 22 or newer.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Run `npm run typecheck` or `npm run build` to check the app.

The app works without an environment file. To enable Gemini-generated answers, create your own `.env.local` and set `GEMINI_API_KEY` and `GEMINI_MODEL` using the names in `.env.example`. The selected question and excerpts are sent to Gemini when generation is enabled. When generation is unavailable, the app shows the retrieved excerpts.

PDF extraction runs in a Next.js route. The interface keeps the extracted text and chat state in memory for the current browser session. Resume comparison runs in the browser after text extraction. PDF uploads support up to 4 MB and 250 pages. Image-only scans need OCR before upload.
