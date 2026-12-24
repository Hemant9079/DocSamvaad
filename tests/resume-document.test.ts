import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_RESUME_STYLE,
  ensureSelectedKeywordsIncluded,
  escapeLatex,
  normalizeEntryLayout,
  normalizeHexColor,
  renderResumeLatex,
  structuredResumeToPlainText,
  validateStructuredResume,
} from '../lib/resume-document.ts';
import type { StructuredResume } from '../lib/resume-document.ts';
import { buildResumeDocxBytes, buildResumePdfBytes } from '../lib/resume-export.ts';

const SAMPLE_RESUME: StructuredResume = {
  name: 'Hemant Kumar',
  contacts: [
    { label: 'LinkedIn', value: 'LinkedIn.com/in/hemant-prajapat15/', url: 'https://linkedin.com/in/hemant-prajapat15/' },
    { label: 'Email', value: 'hkumar954995@gmail.com', url: 'mailto:hkumar954995@gmail.com' },
    { label: 'GitHub', value: 'GitHub.com/Hemant9079', url: 'https://github.com/Hemant9079' },
    { label: 'Mobile', value: '+91-9079600236' },
  ],
  sections: [
    {
      kind: 'skills',
      heading: 'Skills',
      skills: [
        { category: 'Languages', items: 'C++, Java, Python & JS' },
        { category: 'DevOps', items: 'Docker, Jenkins, CI/CD, AWS' },
      ],
    },
    {
      kind: 'entries',
      heading: 'Projects',
      entries: [
        {
          title: 'Online-Grocery-Store',
          date: 'Jan 2026 – Feb 2026',
          links: [{ label: 'GitHub', url: 'https://github.com/example/store' }],
          bullets: ['Built full-stack app with React (TypeScript) and Razorpay (100% uptime).'],
          techStack: 'React, TypeScript, Node.js, Docker',
        },
      ],
    },
    {
      kind: 'entries',
      heading: 'Education',
      entries: [
        {
          title: 'Lovely Professional University',
          location: 'Phagwara, Punjab',
          subtitle: 'B.Tech - Computer Science; CGPA: 7.12',
          date: 'Aug 2023 – Present',
          bullets: [],
        },
      ],
    },
  ],
};

describe('renderResumeLatex', () => {
  it('renders styled LaTeX with accent color, colorlinks=true, and escaped special chars', () => {
    const tex = renderResumeLatex(SAMPLE_RESUME, { ...DEFAULT_RESUME_STYLE, accentColor: '#353B7A' });
    assert.ok(tex.includes('\\definecolor{accent}{HTML}{353B7A}'));
    assert.ok(tex.includes('colorlinks=true,urlcolor=linkcolor,linkcolor=linkcolor'));
    assert.ok(tex.includes('Python \\& JS'));
    assert.ok(tex.includes('100\\% uptime'));
    assert.ok(tex.includes('\\begin{document}'));
    assert.ok(tex.includes('\\end{document}'));
    assert.equal(escapeLatex('A&B_C%'), 'A\\&B\\_C\\%');
    assert.equal(normalizeHexColor('353b7a'), '#353B7A');
    assert.equal(normalizeHexColor('invalid'), '#483A92');
  });

  it('validates structured resume objects strictly and tolerates wrapper/missing kind', () => {
    assert.ok(validateStructuredResume(SAMPLE_RESUME));
    assert.equal(validateStructuredResume({ name: '', sections: [] }), null);
    const wrapped = validateStructuredResume({
      resume: {
        name: 'Hemant',
        sections: [{ heading: 'Skills', skills: [{ category: 'Lang', items: 'TypeScript' }] }],
      },
    });
    assert.ok(wrapped);
    assert.equal(wrapped.sections[0].kind, 'skills');
  });

  it('keeps Education 2-line and promotes Certificate subtitles to inline links', () => {
    const edu = normalizeEntryLayout({
      title: 'Lovely Professional University',
      location: 'Phagwara, Punjab',
      subtitle: 'Bachelor of Technology',
      date: "Aug' 23 - Present",
      bullets: ['Computer Science and Engineering; CGPA: 7.10'],
    }, 'Education');
    assert.equal(edu.bullets.length, 0);
    assert.equal(edu.subtitle, 'Bachelor of Technology - Computer Science and Engineering; CGPA: 7.10');

    const cert = normalizeEntryLayout({
      title: 'Cloud Computing | NPTEL',
      subtitle: 'Certificate',
      date: "Oct' 25",
      bullets: ['Course covering foundational cloud computing concepts.'],
    }, 'Certificates');
    assert.equal(cert.subtitle, undefined);
    assert.deepEqual(cert.links, [{ label: 'Certificate' }]);
    assert.equal(cert.bullets.length, 0);
  });

  it('strips trailing colons from skill categories and guarantees selected keywords are added', () => {
    const cleaned = validateStructuredResume({
      name: 'Hemant',
      sections: [{
        kind: 'skills',
        heading: 'Skills',
        skills: [
          { category: 'Languages:', items: 'Java, Python' },
          { category: 'Tools/Platforms::', items: 'Git, Linux' },
        ],
      }],
    });
    assert.ok(cleaned);
    assert.equal(cleaned.sections[0].kind, 'skills');
    if (cleaned.sections[0].kind === 'skills') {
      assert.equal(cleaned.sections[0].skills[0].category, 'Languages');
      assert.equal(cleaned.sections[0].skills[1].category, 'Tools/Platforms');
    }

    const guaranteed = ensureSelectedKeywordsIncluded(cleaned, ['TypeScript', 'ci cd', 'Python']);
    const text = structuredResumeToPlainText(guaranteed.resumeData);
    assert.ok(text.includes('TypeScript'));
    assert.ok(text.includes('CI/CD'));
    assert.deepEqual(guaranteed.autoInserted, ['TypeScript', 'CI/CD']);
  });

  it('uses colored \\hrule section macro instead of titlesec/tabularx entry gaps', () => {
    const tex = renderResumeLatex(SAMPLE_RESUME, DEFAULT_RESUME_STYLE);
    assert.ok(tex.includes('\\newcommand{\\cvsection}[1]'));
    assert.ok(tex.includes('\\color{accent}\\hrule height 0.6pt'));
    assert.ok(tex.includes('a4paper'));
    assert.ok(!tex.includes('\\usepackage{titlesec}'));
    assert.ok(!tex.includes('\\begin{tabularx}{\\textwidth}{@{}X r@{}}\\textcolor{accent}{\\textbf{'));
  });
});

describe('buildResumePdfBytes', () => {
  it('generates a valid A4 PDF 1.4 binary with GeneralCV accent/link colors and WinAnsi bullets', () => {
    const bytes = buildResumePdfBytes(SAMPLE_RESUME, DEFAULT_RESUME_STYLE);
    const text = new TextDecoder('latin1').decode(bytes);
    assert.ok(text.startsWith('%PDF-1.4\n'));
    assert.ok(text.includes('%%EOF'));
    assert.ok(text.includes('/MediaBox [0 0 595.28 841.89]')); // exact A4
    assert.ok(text.includes('/Subtype /Link'));
    assert.ok(text.includes('Hemant Kumar'));
    assert.ok(text.includes('SKILLS'));
    assert.ok(text.includes('(\\225)')); // WinAnsi bullet octal escape (no UTF-8 mojibake)
    assert.ok(!text.includes('\xC2\x95'));
    assert.ok(text.includes('0.28 0.23 0.57 rg')); // #483A92 accent color
    assert.ok(text.includes('0.18 0.19 0.57 rg')); // #2E3092 link color
  });
});

describe('buildResumeDocxBytes', () => {
  it('generates a valid A4 OOXML ZIP (.docx) containing document.xml and accent styles', () => {
    const bytes = buildResumeDocxBytes(SAMPLE_RESUME, DEFAULT_RESUME_STYLE);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert.equal(view.getUint32(0, true), 0x04034b50); // PK\x03\x04 local header
    const text = new TextDecoder('utf-8').decode(bytes);
    assert.ok(text.includes('[Content_Types].xml'));
    assert.ok(text.includes('_rels/.rels'));
    assert.ok(text.includes('word/document.xml'));
    assert.ok(text.includes('483A92'));
    assert.ok(text.includes('2E3092'));
    assert.ok(text.includes('11906')); // A4 width in twips
    assert.ok(text.includes('Python &amp; JS'));
    assert.ok(text.includes('Georgia'));
  });
});
