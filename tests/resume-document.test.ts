import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyResumePatches,
  buildResumeIndex,
  classifySkillKeyword,
  DEFAULT_RESUME_STYLE,
  ensureSelectedKeywordsIncluded,
  escapeLatex,
  escapeLatexRich,
  extractTechStackPhrases,
  normalizeEntryLayout,
  normalizeHexColor,
  parseInlineBold,
  parseRenderedLatex,
  parseResumeTextFallback,
  planSkillPlacements,
  renderResumeLatex,
  stripInlineBold,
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
    assert.deepEqual(guaranteed.autoInserted, ['TypeScript (Languages)', 'CI/CD (Cloud & DevOps)']);
    assert.deepEqual(guaranteed.createdCategories, ['Cloud & DevOps']);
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
    assert.ok(text.includes('0.28235 0.22745 0.57255 rg')); // #483A92 accent color
    assert.ok(text.includes('0.18039 0.18824 0.57255 rg')); // #2E3092 link color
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

describe('inline bold highlights', () => {
  it('converts **bold** segments consistently across LaTeX, PDF, DOCX, and plain text', () => {
    const richResume: StructuredResume = {
      ...SAMPLE_RESUME,
      sections: [
        {
          kind: 'entries',
          heading: 'Projects',
          entries: [
            {
              title: 'DocSamvaad',
              bullets: ['Cut latency by **42%** using **Redis & Docker**.'],
              techStack: '**Next.js**, PostgreSQL',
            },
          ],
        },
      ],
    };

    assert.deepEqual(parseInlineBold('Cut **42%** fast'), [
      { text: 'Cut ', bold: false },
      { text: '42%', bold: true },
      { text: ' fast', bold: false },
    ]);
    assert.equal(stripInlineBold('Cut **42%** fast'), 'Cut 42% fast');
    assert.equal(escapeLatexRich('By **42%** & **A_B**'), 'By \\textbf{42\\%} \\& \\textbf{A\\_B}');

    const tex = renderResumeLatex(richResume, DEFAULT_RESUME_STYLE);
    assert.ok(tex.includes('\\textbf{42\\%}'));
    assert.ok(tex.includes('\\textbf{Redis \\& Docker}'));

    const pdfText = new TextDecoder('latin1').decode(buildResumePdfBytes(richResume, DEFAULT_RESUME_STYLE));
    assert.ok(pdfText.includes('/F2 9.96 Tf 0 0 0 rg'));
    assert.ok(pdfText.includes('(42%) Tj'));
    assert.ok(!pdfText.includes('**42%**'));

    // Verify real Symbol arrow (\256) instead of ASCII "->" and exact AFM kerning width
    const arrowResume: StructuredResume = {
      ...SAMPLE_RESUME,
      sections: [{
        kind: 'entries',
        heading: 'Projects',
        entries: [{ title: 'Ledger', bullets: ['Fallback Groq → **Gemini** → OpenAI'], techStack: 'Next.js, Gemini' }],
      }],
    };
    const arrowPdf = new TextDecoder('latin1').decode(buildResumePdfBytes(arrowResume, DEFAULT_RESUME_STYLE));
    assert.ok(arrowPdf.includes('/BaseFont /Symbol'));
    assert.ok(arrowPdf.includes('/F4 9.96 Tf 0 0 0 rg') && arrowPdf.includes('(\\256) Tj'));
    assert.ok(!arrowPdf.includes('->'));

    // Verify Education CGPA/Percentage bolding and no dangling "(" at wrap boundary
    const denseCv: StructuredResume = {
      ...SAMPLE_RESUME,
      sections: [
        ...SAMPLE_RESUME.sections,
        {
          kind: 'entries',
          heading: 'Projects',
          entries: [{
            title: 'Ledger',
            bullets: [
              'Persisted session-based auth, saved favourites, and historical analyses in **MongoDB Atlas**; automated **AWS EC2** provisioning (**Terraform**), **Nginx**/PM2 deployment self-healing recovery (**Ansible**), and live service/SSL monitoring (**Nagios** Core + NRPE), deployed on **Vercel** / **Render**.',
            ],
          }],
        },
      ],
    };
    const densePdf = new TextDecoder('latin1').decode(buildResumePdfBytes(denseCv, DEFAULT_RESUME_STYLE));
    assert.ok(densePdf.includes('(CGPA: 7.12) Tj'));
    assert.ok(!densePdf.includes('monitoring () Tj'));

    const docxText = new TextDecoder('utf-8').decode(buildResumeDocxBytes(richResume, DEFAULT_RESUME_STYLE));
    assert.ok(docxText.includes('<w:b/>'));
    assert.ok(docxText.includes('42%'));
    assert.ok(!docxText.includes('**42%**'));
  });

  it('applies fast surgical resume patches without losing unrelated sections', () => {
    const patched = applyResumePatches(SAMPLE_RESUME, [
      { type: 'bold_phrases', sectionHeading: 'Projects', phrases: ['Razorpay', '100% uptime'] },
      { type: 'replace_text', find: 'Online-Grocery-Store', replace: 'GroceryHub' },
      {
        type: 'add_entry',
        sectionHeading: 'Projects',
        position: 'top',
        entry: { title: 'DocSamvaad', date: 'Dec 2026', bullets: ['Built **RAG** workspace.'], techStack: 'Next.js' },
      },
      { type: 'upsert_skill', category: 'DevOps:', items: 'Docker, Jenkins, Kubernetes' },
    ]);

    assert.equal(patched.applied, 4);
    assert.equal(patched.resumeData.sections.length, 3); // Education preserved!
    const projects = patched.resumeData.sections.find((s) => s.heading === 'Projects');
    assert.ok(projects && projects.kind === 'entries');
    assert.equal(projects.entries[0].title, 'DocSamvaad');
    assert.equal(projects.entries[1].title, 'GroceryHub');
    assert.ok(projects.entries[1].bullets[0].includes('**Razorpay**'));
    assert.ok(projects.entries[1].bullets[0].includes('**100% uptime**'));
    const skills = patched.resumeData.sections.find((s) => s.kind === 'skills');
    assert.ok(skills && skills.kind === 'skills');
    assert.equal(skills.skills[1].items, 'Docker, Jenkins, Kubernetes');

    const extracted = extractTechStackPhrases(SAMPLE_RESUME, 'project');
    assert.ok(extracted.includes('React'));
    assert.ok(extracted.includes('Docker'));
    const boldedBySpace = applyResumePatches(SAMPLE_RESUME, [
      { type: 'bold_phrases', sectionHeading: 'Projects', entryTitle: 'Online Grocery Store', phrases: ['React'] },
    ]);
    assert.equal(boldedBySpace.applied, 1);
  });

  it('falls back to deterministic offline parsing when Gemini is overloaded', () => {
    const raw = `
Hemant Kumar
LinkedIn: LinkedIn.com/in/hemant-prajapat15/ | Email: hkumar954995@gmail.com | GitHub: GitHub.com/Hemant9079
SKILLS
• Languages: C++, Java, JavaScript
• DevOps: Docker, Jenkins
PROJECTS
Online-Grocery-Store | GitHub | Live Jan 2026 – Feb 2026
• Built full-stack e-commerce app with React and Node.js.
• Tech Stack: React, Node.js, Docker
EDUCATION
Lovely Professional University Aug 2023 – Present
Bachelor of Technology - CSE; CGPA: 7.12
    `;
    const parsed = parseResumeTextFallback(raw, [
      { label: 'GitHub', url: 'https://github.com/example/store' },
    ]);
    assert.ok(parsed);
    assert.equal(parsed.name, 'Hemant Kumar');
    assert.ok(parsed.contacts.some((c) => c.label === 'Email' && c.value === 'hkumar954995@gmail.com'));
    assert.ok(parsed.sections.some((s) => s.kind === 'skills'));
    const projects = parsed.sections.find((s) => s.heading === 'PROJECTS');
    assert.ok(projects && projects.kind === 'entries');
    assert.equal(projects.entries[0].title, 'Online-Grocery-Store');
    assert.equal(projects.entries[0].techStack, 'React, Node.js, Docker');
  });

  it('indexes CV entries/bullets and edits exact targetId precisely', () => {
    const index = buildResumeIndex(SAMPLE_RESUME);
    assert.ok(index.some((item) => item.id === 'S1.E0' && item.label.includes('Online-Grocery-Store')));
    assert.ok(index.some((item) => item.id === 'S1.E0.B0'));
    assert.ok(index.some((item) => item.id === 'S1.E0.T'));

    const patched = applyResumePatches(SAMPLE_RESUME, [
      { type: 'update_bullet', targetId: 'S1.E0.B0', text: 'Built **e-commerce** app with **Razorpay**.' },
      { type: 'bold_phrases', targetId: 'S1.E0.T', phrases: ['Docker'] },
    ]);
    assert.equal(patched.applied, 2);
    const projects = patched.resumeData.sections[1];
    assert.ok(projects.kind === 'entries');
    assert.equal(projects.entries[0].bullets[0], 'Built **e-commerce** app with **Razorpay**.');
    assert.ok(projects.entries[0].techStack?.includes('**Docker**'));
  });

  it('round-trips renderResumeLatex edits back through parseRenderedLatex', () => {
    const tex = renderResumeLatex(SAMPLE_RESUME, { ...DEFAULT_RESUME_STYLE, accentColor: '#1E3A8A' })
      .replace('100\\% uptime', '\\textbf{100\\% uptime}')
      .replace('Online-Grocery-Store', 'GroceryHub');
    const parsed = parseRenderedLatex(tex, DEFAULT_RESUME_STYLE);
    assert.equal(parsed.exact, true);
    assert.equal(parsed.style.accentColor, '#1E3A8A');
    assert.ok(parsed.resumeData);
    assert.equal(parsed.resumeData.name, 'Hemant Kumar');
    const projects = parsed.resumeData.sections.find((s) => s.heading === 'Projects');
    assert.ok(projects && projects.kind === 'entries');
    assert.equal(projects.entries[0].title, 'GroceryHub');
    assert.ok(projects.entries[0].bullets[0].includes('**100% uptime**'));
  });

  it('classifies keywords into proper Skills categories, creates new rows, and never pollutes Soft Skills', () => {
    assert.equal(classifySkillKeyword('microservices').targetCategory, 'Architecture & Concepts');
    assert.equal(classifySkillKeyword('google cloud').targetCategory, 'Cloud & DevOps');
    assert.equal(classifySkillKeyword('testing').targetCategory, 'Testing & Security');
    assert.equal(classifySkillKeyword('relational').targetCategory, 'Databases');
    assert.equal(classifySkillKeyword('remote').skip, true);

    const baseWithSoft: StructuredResume = {
      name: 'Hemant',
      contacts: [],
      sections: [{
        kind: 'skills',
        heading: 'Skills',
        skills: [
          { category: 'Languages', items: 'C++, Java' },
          { category: 'Soft Skills', items: 'Problem Solving' },
        ],
      }],
    };
    const plan = planSkillPlacements(['Languages', 'Soft Skills'], ['spring boot', 'microservices', 'testing', 'remote']);
    assert.ok(plan.some((g) => g.category === 'Frameworks & Libraries' && g.isNewCategory));
    assert.ok(plan.some((g) => g.category === 'Architecture & Concepts' && g.isNewCategory));
    assert.ok(plan.some((g) => g.skipped && g.items.includes('remote')));

    const updated = ensureSelectedKeywordsIncluded(baseWithSoft, ['spring boot', 'relational', 'remote']);
    assert.deepEqual(updated.skippedKeywords, ['remote']);
    assert.ok(updated.createdCategories.includes('Databases'));
    const skills = updated.resumeData.sections[0];
    assert.ok(skills.kind === 'skills');
    assert.equal(skills.skills[skills.skills.length - 1].category, 'Soft Skills');
    assert.equal(skills.skills[skills.skills.length - 1].items, 'Problem Solving');
  });
});
