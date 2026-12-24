import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildLineDiff,
  latexToPlainText,
  reassembleLatexDocument,
  splitLatexDocument,
  validateTailoredLatex,
} from '../lib/latex.ts';

const SAMPLE_TEX = `\\documentclass[10pt,letterpaper]{article}
\\usepackage[margin=0.5in]{geometry}
\\usepackage{hyperref}
\\begin{document}
% Header comment
\\textbf{Hemant Kumar} \\\\
Skills: Python, SQL, Git, Docker \\& Linux
\\begin{itemize}
  \\item Built \\href{https://example.com}{DocSamvaad} with Next.js
\\end{itemize}
\\end{document}
`;

describe('split & reassemble', () => {
  it('locks the preamble byte-for-byte when reassembling', () => {
    const parts = splitLatexDocument(SAMPLE_TEX);
    assert.equal(parts.hasDocumentEnv, true);
    assert.ok(parts.preamble.includes('\\documentclass[10pt,letterpaper]{article}'));
    assert.ok(parts.preamble.includes('\\usepackage[margin=0.5in]{geometry}'));

    const updatedBody = parts.body.replace('Docker \\& Linux', 'Docker, Kubernetes \\& Linux');
    const rebuilt = reassembleLatexDocument(parts, updatedBody);
    assert.equal(rebuilt.slice(0, parts.preamble.length), parts.preamble);
    assert.ok(rebuilt.includes('Kubernetes'));
    assert.ok(rebuilt.endsWith('\\end{document}\n'));
  });
});

describe('validateTailoredLatex', () => {
  it('accepts balanced body edits and warns on large growth', () => {
    const { body } = splitLatexDocument(SAMPLE_TEX);
    const ok = validateTailoredLatex(body, body.replace('Git', 'Git, CI/CD'), 'preserve');
    assert.equal(ok.ok, true);
    assert.equal(ok.warnings.length, 0);

    const bloated = validateTailoredLatex(body, body + '\n\\item Extra line '.repeat(12), 'preserve');
    assert.equal(bloated.ok, true);
    assert.equal(bloated.warnings.length, 1);
  });

  it('rejects unbalanced braces, mismatched environments, or preamble injection', () => {
    const { body } = splitLatexDocument(SAMPLE_TEX);
    assert.equal(validateTailoredLatex(body, '\\textbf{unclosed', 'preserve').ok, false);
    assert.equal(validateTailoredLatex(body, '\\begin{itemize}\\item Hi', 'preserve').ok, false);
    assert.equal(validateTailoredLatex(body, '\\documentclass{article}\n' + body, 'preserve').ok, false);
    assert.equal(validateTailoredLatex('', '\\textbf{No doc env}', 'template').ok, false);
  });
});

describe('latexToPlainText', () => {
  it('extracts readable text while stripping preamble and comments', () => {
    const plain = latexToPlainText(SAMPLE_TEX);
    assert.ok(!plain.includes('\\documentclass'));
    assert.ok(!plain.includes('Header comment'));
    assert.ok(plain.includes('Hemant Kumar'));
    assert.ok(plain.includes('DocSamvaad'));
    assert.ok(plain.includes('Docker & Linux'));
    assert.ok(plain.includes('Next.js'));
  });
});

describe('buildLineDiff', () => {
  it('marks unchanged, removed, and added lines cleanly', () => {
    const diff = buildLineDiff('a\nb\nc', 'a\nB\nc');
    assert.deepEqual(diff, [
      { type: 'same', text: 'a' },
      { type: 'removed', text: 'b' },
      { type: 'added', text: 'B' },
      { type: 'same', text: 'c' },
    ]);
  });
});
