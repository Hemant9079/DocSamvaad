import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { checkedPatches, groundedExtraction, lockedBody } from '../lib/resume-accuracy.ts';
import { extractStructuredResume, runResumeAssistant, tailorLatexResume } from '../lib/gemini.ts';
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
});
