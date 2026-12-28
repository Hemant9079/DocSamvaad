import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { checkedPatches, groundedExtraction, lockedBody } from '../lib/resume-accuracy.ts';
import { extractStructuredResume, runResumeAssistant, suggestAssistantPrompt, tailorLatexResume } from '../lib/gemini.ts';
import { normalizeEntryLayout, parseResumeTextFallback, repairBrokenHyphens } from '../lib/resume-document.ts';

const source = [
  'Asha Rao', 'asha@example.org', 'Professional Summary', 'Developer building tools',
  'Core Skills', 'Languages: Java, SQL', 'Professional Experience', 'Acme | Developer',
  '2023 – 2025', '• Built **Java** tools', '• Created SQL reports', 'Tech Stack: Java, SQL',
  'Education', 'Example University | BSc 2025',
].join('\n');
const base = parseResumeTextFallback(source)!;
const assistant = (instruction: string) => runResumeAssistant({instruction, resumeData:base, activeSection:'resume', messages:[]});
const body = '\n\\section{Skills}\n  \\textbf{Tools}: Git\n\\section{Education}\nExample University 2025\n';
const tex = '\\documentclass{article}\n\\begin{document}' + body + '\\end{document}\n% unchanged';
const originalFetch = globalThis.fetch;
const env = {...process.env};
let replies: unknown[], inputs: string[];
beforeEach(() => {
  process.env.GEMINI_API_KEY = 'fake';
  process.env.GEMINI_MODEL = 'mock';
  replies = [];
  inputs = [];
  globalThis.fetch = async (_, init) => {
    inputs.push(String(init?.body));
    const text = JSON.stringify(replies.shift() ?? {});
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  };
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const k of ['GEMINI_API_KEY','GEMINI_MODEL']) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
});

describe('Resume accuracy', () => {
  it('repairs split PDF words and keeps genuine compound hyphens', () => {
    const raw = 'Candidate\nProjects\nStore\n• Built location-\nbased delivery and inte-\ngrated checkout.';
    const data = parseResumeTextFallback(raw)!;
    assert.equal(data.sections[0].kind, 'entries');
    assert.deepEqual(data.sections[0].entries[0].bullets,['Built location-based delivery and integrated checkout.']);
    assert.ok(groundedExtraction(data, raw));
  });
  it('joins PDF line wraps, pairs qualifications and uses distinct project URLs', () => {
    const text = [
      'Candidate', 'Projects', 'Store | GitHub | Live Jan 2025 – Apr 2025',
      '• Built a store with', 'online checkout.',
      '• Tech Stack: Java,', 'SQL, Docker',
      'Portal | GitHub | Demo [Start Month] - Apr 2019', '• Built a portal.',
      'Education', 'College', 'BSc 2022 – 2025', 'School', 'Intermediate 2020 – 2022',
    ].join('\n');
    const links = ['GitHub','Live','GitHub','Demo'].map((label,i) => ({label,url:'https://example.org/'+i}));
    const data = parseResumeTextFallback(text,links)!;
    const [projects, education] = data.sections;
    assert.ok(projects.kind === 'entries' && education.kind === 'entries');
    assert.equal(projects.entries.length,2);
    assert.deepEqual(projects.entries.flatMap(e => e.links),links);
    assert.deepEqual(projects.entries[0].bullets,['Built a store with online checkout.']);
    assert.equal(projects.entries[0].techStack,'Java, SQL, Docker');
    assert.equal(projects.entries[1].date,'[Start Month] - Apr 2019');
    assert.deepEqual(education.entries.map(e => e.subtitle),['BSc','Intermediate']);
  });
  it('keeps year ranges, separate dates, tech stacks and real contact links', () => {
    assert.ok(groundedExtraction(base, source));
    assert.equal(base.contacts[0].url,'mailto:asha@example.org');
    assert.equal(base.summary,'Developer building tools');
    const section = base.sections[1];
    assert.ok(section.kind === 'entries');
    assert.equal(section.entries[0].date,'2023 – 2025');
    assert.equal(section.entries[0].techStack,'Java, SQL');
    assert.equal(section.entries[0].bullets.length,2);
  });
  it('rejects hallucinated employer, skill, metric, URL or omitted section', () => {
    for (const [a,b] of [['Acme','FakeCorp'],['Java, SQL','Java, AWS'],['SQL reports','SQL reports 99%'],['mailto:asha@example.org','https://fake.test']]) {
      assert.ok(!groundedExtraction(JSON.parse(JSON.stringify(base).replace(a,b)), source));
    }
    assert.ok(!groundedExtraction({...base, sections:base.sections.slice(0,1)},source));
  });
  it('falls back to source text when model invents experience', async () => {
    replies.push({...base,summary:'Managed 50 developers at FakeCorp'});
    const result = await extractStructuredResume(source);
    assert.deepEqual(result.resumeData, base);
  });
  it('restores original verbs during extraction without discarding verified fields', async () => {
    const input = source.replace('Built **Java** tools', 'Implemented secure login for the Java application');
    const candidate = parseResumeTextFallback(input.replace('Implemented', 'Integrated'))!;
    replies.push({...candidate, changesSummary: ['Transcribed']});
    const result = await extractStructuredResume(input);
    assert.deepEqual(result.changesSummary, ['Transcribed']);
    assert.equal(result.resumeData.sections[1].kind, 'entries');
    assert.equal(result.resumeData.sections[1].entries[0].bullets[0], 'Implemented secure login for the Java application');
  });
  it('isolates extraction from job requirements and adds only confirmed skills', async () => {
    replies.push(base);
    const result = await tailorLatexResume({mode:'template', source, description:'Must have Kubernetes',selectedKeywords:['Python'],fontSize:'10pt'});
    assert.doesNotMatch(inputs[0], /Kubernetes|Python/);
    assert.match(JSON.stringify(result.resumeData),/Python/);
    assert.doesNotMatch(JSON.stringify(result.resumeData),/Kubernetes/);
  });
  it('changes one graduation year without touching work dates or formatting', async () => {
    const result = await assistant('Change my graduation year from 2025 to 2026.');
    assert.deepEqual(result.updatedResume, parseResumeTextFallback(source.replace('BSc 2025','BSc 2026')));
    assert.equal(inputs.length,0);
    assert.equal(result.stylePatch,undefined);
  });
  it('does not guess when a replacement is ambiguous', async () => {
    assert.equal((await assistant('Replace 2025 with 2026')).updatedResume, undefined);
    assert.equal(inputs.length,0);
  });
  it('preserves all other LaTeX bytes for a named correction', async () => {
    const result = await runResumeAssistant({instruction:'Change graduation year from 2025 to 2026',activeSection:'resume',messages:[],latexMode:'preserve',latexSource:tex});
    assert.equal(result.updatedLatex,tex.replace('2025','2026'));
  });
  it('rejects formatting changes and new claims in locked LaTeX', () => {
    const valid = body.replace('Git','Git, Docker');
    assert.ok(lockedBody(body,valid,'',['Docker']));
    for (const change of [valid.replace('textbf','textit'), valid.replace('2025','2024'),valid.replace('Git','Git, AWS'), valid.trim()]) {
      assert.ok(!lockedBody(body,change,'',['Docker']));
    }
  });
  it('allows a scoped rewrite while preserving inline bold', async () => {
    replies.push({reply:'Review',ops:[{type:'update_bullet',targetId:'S1.E0.B0',text:'Developed **Java** tools'}]});
    const result = await assistant('Rewrite the first bullet at Acme');
    assert.deepEqual(result.updatedResume,parseResumeTextFallback(source.replace('Built','Developed')));
  });
  it('rejects invented claims, wrong targets and unsolicited formatting atomically', async () => {
    const ok = {type:'update_bullet',targetId:'S1.E0.B0',text:'Developed **Java** tools'};
    for (const edit of [
      {ops:[{...ok,text:'Managed AWS systems'}]}, {ops:[{...ok,text:'Built Java tools'}]},
      {ops:[{...ok,text:'Built **Java** tools for 20 clients'}]},
      {ops:[{...ok,targetId:'S1.E0.B1',text:'Developed SQL reports'}]},
      {ops:[ok,{type:'upsert_skill',category:'Languages',items:'Python'}]},
      {ops:[ok],stylePatch:{fontSize:'9pt'}}, {updatedResume:base},
    ]) {
      replies.push({reply:'Applied',...edit});
      const result = await assistant('Rewrite the first bullet at Acme');
      assert.equal(result.updatedResume,undefined);
      assert.equal(result.stylePatch,undefined);
      assert.match(result.reply,/No changes/);
    }
  });
  it('matches whole skill names and limits the edit to the requested section', async () => {
    const data = parseResumeTextFallback(source.replace('Java, SQL','JavaScript, Java, SQL'))!;
    const result = await runResumeAssistant({instruction:'Replace Java with Kotlin in Skills',resumeData:data,activeSection:'resume',messages:[]});
    assert.deepEqual(result.updatedResume,parseResumeTextFallback(source.replace('Java, SQL','JavaScript, Kotlin, SQL')));
  });
  it('rejects an edit to another employer, even when both are in Experience', () => {
    const data = parseResumeTextFallback(source.replace('Education','OtherCorp | Analyst 2024\\n• Built reports\\nEducation'))!;
    assert.equal(checkedPatches(data,[{type:'update_bullet',targetId:'S1.E1.B0',text:'Developed reports'}],
      'Improve my experience at Acme'),undefined);
  });
  it('requires new experience to be supplied explicitly', () => {
    const add = (title:string) => checkedPatches(base,[{type:'add_entry',sectionHeading:'Professional Experience',entry:{title,bullets:[]}}],
      'Add professional experience at Oak Labs');
    assert.ok(add('Oak Labs'));
    assert.equal(add('FakeCorp'),undefined);
  });
  it('refuses unsupported data in an initial edit before building the baseline', async () => {
    replies.push({...base,summary:'Expert in Kubernetes'});
    const result = await runResumeAssistant({instruction:'Change graduation year from 2025 to 2026',plainResume:source,jobDescription:'Kubernetes',activeSection:'resume',messages:[]});
    assert.deepEqual(result.updatedResume,parseResumeTextFallback(source.replace('BSc 2025','BSc 2026')));
    assert.doesNotMatch(inputs[0],/Kubernetes|2026/);
  });
  it('never deletes an employer when asked to remove a bullet', () => {
    const remove = (request: string) => checkedPatches(base,[{type:'remove_entry',targetId:'S1.E0',entryTitle:'Acme'}],request);
    assert.equal(remove('Remove the first bullet at Acme'),undefined);
    assert.ok(remove('Delete the entry for Acme'));
  });
  it('never replaces existing skills when adding a confirmed skill', () => {
    const add = (items: string) => checkedPatches(base,[{type:'upsert_skill',category:'Languages',items}],'Add Python to skills');
    assert.ok(add('Java, SQL, Python'));
    assert.ok(!add('Python'));
    assert.ok(!add('Java, SQL, Python, AWS'));
  });
  it('supports ordinal entry removal combined with fit into single page', async () => {
    const withCerts = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'CERTIFICATIONS',
          kind: 'entries' as const,
          entries: [
            { title: 'Cert One', date: '2025', bullets: [] },
            { title: 'Cert Two', date: '2025', bullets: [] },
            { title: 'Cert Three', date: '2025', bullets: [] },
          ],
        },
      ],
    };
    const certSectionIdx = withCerts.sections.length - 1;
    replies.push({
      reply: 'Removed the second certificate and tightened spacing to fit on one page.',
      changes: ['Removed Cert Two', 'Set spacing to compact'],
      ops: [{ type: 'remove_entry', targetId: `S${certSectionIdx}.E1`, entryTitle: 'Cert Two' }],
      stylePatch: { spacing: 'compact' },
    });
    const result = await runResumeAssistant({
      instruction: 'remove second certificate and fit into single page',
      resumeData: withCerts,
      activeSection: 'resume',
      messages: [],
    });
    const certs = result.updatedResume?.sections[certSectionIdx];
    assert.ok(certs && certs.kind === 'entries');
    assert.deepEqual(certs.entries.map((e) => e.title), ['Cert One', 'Cert Three']);
    assert.deepEqual(result.stylePatch, { spacing: 'compact' });
    // Reject mismatched ordinal index.
    assert.equal(
      checkedPatches(withCerts, [{ type: 'remove_entry', targetId: `S${certSectionIdx}.E0`, entryTitle: 'Cert One' }], 'remove second certificate'),
      undefined,
    );
  });
  it('repairs inline broken hyphens and splits jammed Education locations', () => {
    assert.equal(
      repairBrokenHyphens('Solved greedy tech- niques and location- based delivery in full- stack apps.'),
      'Solved greedy techniques and location-based delivery in full-stack apps.',
    );
    const edu = normalizeEntryLayout({
      title: 'Lovely Professional University Phagwara, Punjab',
      subtitle: 'Bachelor of Technology - Computer Science; CGPA: 7.12',
      date: 'Aug 2023 – Present',
      bullets: [],
    }, 'EDUCATION');
    assert.equal(edu.title, 'Lovely Professional University');
    assert.equal(edu.location, 'Phagwara, Punjab');

    const school = normalizeEntryLayout({
      title: 'Tagore Public Sr. Sec. School Churu, Rajasthan',
      subtitle: 'Intermediate; PCM; Percentage: 84%',
      date: 'Mar 2021 – May 2022',
      bullets: ['Practiced greedy tech- niques.'],
    }, 'EDUCATION');
    assert.equal(school.title, 'Tagore Public Sr. Sec. School');
    assert.equal(school.location, 'Churu, Rajasthan');
    assert.match(school.subtitle ?? '', /techniques/);

    // Already-split education entries remain untouched.
    const untouched = normalizeEntryLayout({
      title: 'Example University',
      location: 'Austin, Texas',
      subtitle: 'BSc',
      bullets: [],
    }, 'EDUCATION');
    assert.equal(untouched.title, 'Example University');
    assert.equal(untouched.location, 'Austin, Texas');
  });
  it('highlights key points of projects via fast-path and validates bold_phrases against CV text', async () => {
    const projectCv = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'PROJECTS',
          kind: 'entries' as const,
          entries: [
            {
              title: 'Online-Grocery-Store',
              bullets: ['Built e-commerce store with React and Razorpay checkout supporting 100% uptime.'],
              techStack: 'Tech Stack: React, TypeScript',
            },
          ],
        },
      ],
    };
    const fast = await runResumeAssistant({
      instruction: 'high light key points of projects',
      resumeData: projectCv,
      activeSection: 'editor',
      messages: [],
    });
    assert.equal(inputs.length, 0);
    const projSec = fast.updatedResume?.sections.at(-1);
    assert.ok(projSec && projSec.kind === 'entries');
    assert.match(projSec.entries[0].bullets[0], /\*\*React\*\*/);
    assert.match(projSec.entries[0].bullets[0], /\*\*Razorpay\*\*/);

    const fastTypo = await runResumeAssistant({
      instruction: 'high light key poiny in my project section',
      resumeData: projectCv,
      activeSection: 'editor',
      messages: [],
    });
    assert.equal(inputs.length, 0);
    assert.ok(fastTypo.updatedResume);

    // Valid bold_phrases from CV text (not repeated in prompt) passes; fabricated phrase fails.
    const projIdx = projectCv.sections.length - 1;
    assert.ok(checkedPatches(
      projectCv,
      [{ type: 'bold_phrases', targetId: `S${projIdx}.E0`, phrases: ['e-commerce store'] }],
      'high light key points of projects',
    ));
    assert.ok(checkedPatches(
      projectCv,
      [{ type: 'bold_phrases', sectionHeading: 'Projects', phrases: ['Razorpay checkout'] }],
      'highlight key points of projects',
    ));
    assert.equal(
      checkedPatches(
        projectCv,
        [{ type: 'bold_phrases', targetId: `S${projIdx}.E0`, phrases: ['Kubernetes cluster'] }],
        'high light key points of projects',
      ),
      undefined,
    );

    // Partial already-bolded entries still succeed when all ops are bold_phrases; "Projects section" resolves.
    const twoProjects = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'PROJECTS',
          kind: 'entries' as const,
          entries: [
            { title: 'Alpha', bullets: ['Built **React** app with cart management.'] },
            { title: 'Beta', bullets: ['Built API with Redis caching.'] },
          ],
        },
      ],
    };
    const twoIdx = twoProjects.sections.length - 1;
    const partialBold = checkedPatches(
      twoProjects,
      [
        { type: 'bold_phrases', targetId: `S${twoIdx}.E0`, phrases: ['React'] }, // already bold
        { type: 'bold_phrases', targetId: `S${twoIdx}.E1`, phrases: ['Redis caching'] }, // newly bold
      ],
      'high light key poiny in my project section',
    );
    assert.ok(partialBold);
    const secHeadingRes = checkedPatches(
      twoProjects,
      [{ type: 'bold_phrases', sectionHeading: 'Projects section', phrases: ['cart management'] }],
      'high light key poiny in my project section',
    );
    assert.ok(secHeadingRes);
    // All-already-bold reports bold_already_applied instead of generic rejection.
    let reason = '';
    const alreadyDone = checkedPatches(
      twoProjects,
      [{ type: 'bold_phrases', targetId: `S${twoIdx}.E0`, phrases: ['React'] }],
      'highlight key points in my project section',
      [],
      (r) => { reason = r; },
    );
    assert.equal(alreadyDone, undefined);
    assert.equal(reason, 'bold_already_applied');
    // Bold-only update_bullet succeeds on highlight request; adding claims or stripping bold stays blocked.
    assert.ok(checkedPatches(
      twoProjects,
      [{ type: 'update_bullet', targetId: `S${twoIdx}.E0.B0`, text: 'Built **React** app with **cart management**.' }],
      'high light key poiny in my project section',
    ));
    assert.equal(checkedPatches(
      twoProjects,
      [{ type: 'update_bullet', targetId: `S${twoIdx}.E0.B0`, text: 'Built React app with **cart management**.' }],
      'high light key poiny in my project section',
    ), undefined);
  });
  it('allows RAG-grounded edits from retrievedSources while still blocking ungrounded or JD-only facts', async () => {
    const ragSources = [
      {
        kind: 'pdf' as const,
        label: 'cert.pdf · p.1',
        excerpt: 'Completed Cloud Workshop at Sky Labs in May 2026 covering Terraform and Ansible.',
      },
    ];
    replies.push({
      reply: 'Added Cloud Workshop from cert.pdf · p.1.',
      changes: ['Added Cloud Workshop'],
      ops: [{
        type: 'add_entry',
        sectionHeading: 'Professional Experience',
        entry: { title: 'Cloud Workshop', subtitle: 'Sky Labs', date: 'May 2026', bullets: [] },
      }],
    });
    const ok = await runResumeAssistant({
      instruction: 'Add my Cloud Workshop to professional experience from my notes pdf',
      resumeData: base,
      jobDescription: 'Requires Kubernetes and Rust',
      activeSection: 'editor',
      messages: [],
      ragSources,
    });
    assert.match(inputs[0], /RAG GROUNDING RULE/);
    assert.ok(ok.updatedResume);

    assert.ok(checkedPatches(
      base,
      [{ type: 'upsert_skill', category: 'Languages', items: 'Java, SQL, Terraform' }],
      'Add Terraform from my PDF to skills',
      ragSources,
    ));
    // JD-only or hallucinated facts remain blocked even when RAG is active.
    assert.equal(
      checkedPatches(
        base,
        [{ type: 'upsert_skill', category: 'Languages', items: 'Java, SQL, Kubernetes' }],
        'Add skills from my PDF',
        ragSources,
      ),
      undefined,
    );
  });
  it('strips duplicate Tech Stack prefixes and fixes broken -ing wraps without merging compounds', () => {
    const normalized = normalizeEntryLayout({
      title: 'Online-Grocery-Store',
      bullets: ['Added product brows- ing with self-healing and problem-solving workflows.'],
      techStack: '**Tech Stack:** Tech Stack: React, TypeScript',
    }, 'PROJECTS');
    assert.equal(normalized.techStack, 'React, TypeScript');
    assert.equal(
      normalized.bullets[0],
      'Added product browsing with self-healing and problem-solving workflows.',
    );
    assert.equal(
      repairBrokenHyphens('well- being decision- making self- healing brows- ing develop- ing'),
      'well- being decision- making self- healing browsing developing',
    );
  });
  it('returns clean suffix completions for assistant prompt autocomplete', async () => {
    assert.equal(await suggestAssistantPrompt({ prefix: 'h' }), '');
    assert.equal(inputs.length, 0);

    // Strips duplicated prefix if Gemini echoes the partial command.
    replies.push({});
    globalThis.fetch = async (_, init) => {
      inputs.push(String(init?.body));
      return Response.json({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Highlight key points in my Projects section' }] } }],
      });
    };
    const suffix = await suggestAssistantPrompt({
      prefix: 'Highlight key',
      sections: ['PROJECTS'],
      entries: ['Ledger'],
    });
    assert.equal(suffix, ' points in my Projects section');
    assert.match(inputs[0], /PROJECTS/);
    assert.match(inputs[0], /Ledger/);
  });
  it('understands ordinal targets, informal grammar, typos, and normalized dates without allowing ungrounded values', () => {
    const cv = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'PROJECTS',
          kind: 'entries' as const,
          entries: [
            { title: 'Online-Grocery-Store', date: 'Jan 2026 – Feb 2026', bullets: ['Built store.'] },
            { title: 'Ledger', date: 'Jul 2026 – Aug 2026', bullets: ['Built agent.'] },
            { title: 'DocSamvaad', date: 'Dec 2026', bullets: ['Built RAG workspace.'] },
          ],
        },
      ],
    };
    const pIdx = cv.sections.length - 1;

    // Exact phrase from user screenshot: ordinal + informal "like" + lowercase + ASCII hyphen.
    const updated = checkedPatches(
      cv,
      [{ type: 'update_entry', targetId: `S${pIdx}.E2`, entryTitle: 'DocSamvaad', date: 'Dec 2026 – Jan 2027' }],
      'in my third project update date like dec 2026 - jan 2027',
    );
    const sec = updated?.sections[pIdx];
    assert.ok(sec && sec.kind === 'entries');
    assert.equal(sec.entries[2].date, 'Dec 2026 – Jan 2027');

    // "to" range phrasing with typo verb ("chage") also works.
    assert.ok(checkedPatches(
      cv,
      [{ type: 'update_entry', targetId: `S${pIdx}.E1`, entryTitle: 'Ledger', date: 'Jan 2025 – Mar 2025' }],
      'in my 2nd project chage date to jan 2025 to mar 2025',
    ));

    // Wrong ordinal target or ungrounded date must still be rejected.
    assert.equal(
      checkedPatches(
        cv,
        [{ type: 'update_entry', targetId: `S${pIdx}.E0`, entryTitle: 'Online-Grocery-Store', date: 'Dec 2026 – Jan 2027' }],
        'in my third project update date like dec 2026 - jan 2027',
      ),
      undefined,
    );
    assert.equal(
      checkedPatches(
        cv,
        [{ type: 'update_entry', targetId: `S${pIdx}.E2`, entryTitle: 'DocSamvaad', date: 'Dec 2028 – Jan 2029' }],
        'in my third project update date like dec 2026 - jan 2027',
      ),
      undefined,
    );

    // Typoed skill addition ("ad ... in skil").
    assert.ok(checkedPatches(
      cv,
      [{ type: 'upsert_skill', category: 'Languages', items: 'Java, SQL, Python' }],
      'pls ad python in skil',
    ));

    // Unchanged extra fields or full month names on update_entry must still succeed without wiping other fields.
    const withExtraFields = checkedPatches(
      cv,
      [{
        type: 'update_entry',
        targetId: `S${pIdx}.E2`,
        entryTitle: 'DocSamvaad',
        title: 'DocSamvaad',
        subtitle: '',
        bullets: [],
        date: 'December 2026 – January 2027',
      }],
      'in my third project update date like dec 2026 - jan 2027',
    );
    const extraSec = withExtraFields?.sections[pIdx];
    assert.ok(extraSec && extraSec.kind === 'entries');
    assert.equal(extraSec.entries[2].date, 'December 2026 – January 2027');
    assert.deepEqual(extraSec.entries[2].bullets, ['Built RAG workspace.']);
  });
  it('updates ordinal project dates via the 0ms fast-path even with informal phrasing', async () => {
    const cv = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'PROJECTS',
          kind: 'entries' as const,
          entries: [
            { title: 'Online-Grocery-Store', date: 'Jan 2026 – Feb 2026', bullets: ['Built store.'] },
            { title: 'Ledger', date: 'Jul 2026 – Aug 2026', bullets: ['Built agent.'] },
            { title: 'DocSamvaad', date: 'Dec 2026', bullets: ['Built RAG workspace.'] },
          ],
        },
      ],
    };
    const res = await runResumeAssistant({
      instruction: 'in my third project update date like dec 2026 - jan 2027',
      resumeData: cv,
      activeSection: 'editor',
      messages: [],
    });
    assert.equal(inputs.length, 0);
    const sec = res.updatedResume?.sections.at(-1);
    assert.ok(sec && sec.kind === 'entries');
    assert.equal(sec.entries[2].date, 'Dec 2026 – Jan 2027');
    assert.equal(sec.entries[0].date, 'Jan 2026 – Feb 2026');
  });
  it('adds grammar-polished bullets to existing entries across multi-turn follow-ups while blocking invented metrics', async () => {
    const cv = {
      ...base,
      sections: [
        ...base.sections,
        {
          heading: 'PROJECTS',
          kind: 'entries' as const,
          entries: [
            { title: 'Online-Grocery-Store', bullets: ['Built store.'] },
            { title: 'Ledger', bullets: ['Built agent.'] },
            { title: 'DocSamvaad', bullets: ['Built RAG workspace.'] },
          ],
        },
      ],
    };
    const pIdx = cv.sections.length - 1;
    replies.push({
      reply: 'Added a polished bullet describing your AI agent to DocSamvaad.',
      changes: ['Added AI agent bullet to DocSamvaad'],
      ops: [{
        type: 'add_bullet',
        targetId: `S${pIdx}.E2`,
        text: 'Integrated an AI agent to assist users and improve the overall experience.',
      }],
    });
    const res = await runResumeAssistant({
      instruction: 'ther i use agent that help user for better experence , first make correct with grammeer , then you add something likr this',
      resumeData: cv,
      activeSection: 'editor',
      messages: [
        { role: 'user', text: 'add one point in my third project , analyse you and suggest me what should i add' },
        { role: 'assistant', text: 'Please supply the specific point you would like to add to your third project.' },
      ],
    });
    const proj = res.updatedResume?.sections[pIdx];
    assert.ok(proj && proj.kind === 'entries');
    assert.equal(proj.entries[2].bullets.length, 2);
    assert.match(proj.entries[2].bullets[1], /Integrated an AI agent/);

    // Fabricated metrics/percentages must still be rejected.
    let reason = '';
    const rejected = checkedPatches(
      cv,
      [{ type: 'add_bullet', targetId: `S${pIdx}.E2`, text: 'Integrated an AI agent that improved user experience by 45%.' }],
      'ther i use agent that help user for better experence, fix grammar and add',
      [],
      (r) => { reason = r; },
      ['add one point in my third project'],
    );
    assert.equal(rejected, undefined);
    assert.equal(reason, 'add_bullet_invented_number');
  });
});
