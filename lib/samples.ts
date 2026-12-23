import type { StudyDocument } from './study';

export const sampleNotes: StudyDocument = {
  id: 'sample-notes',
  name: 'Learning and Memory — sample notes',
  pages: [
    'Active recall means retrieving information from memory before looking at the answer. Examples include answering flashcards, writing a summary from memory, and explaining a concept aloud. Checking your answer afterward helps correct mistakes.',
    'Spaced repetition means reviewing material at increasing intervals. Start by reviewing new material the next day, then revisit it several days later. Give difficult topics shorter intervals and topics you can recall confidently longer intervals.',
    'Interleaving means mixing related problem types during practice. By alternating between problem types, learners practise choosing a solution method as well as applying it. Begin with worked examples before mixing unfamiliar topics.',
  ],
};

export const sampleFaq: StudyDocument = {
  id: 'sample-faq',
  name: 'Campus Handbook — fictional sample',
  pages: [
    'Library hours at the fictional Sample College are 8 a.m. to 8 p.m. Monday through Friday and 10 a.m. to 4 p.m. on Saturdays. The library is closed on Sundays. A student ID is required to borrow books.',
    'At the fictional Sample College, an official transcript can be requested through the student portal under Academic Records. Standard transcript requests are processed within five business days.',
    'At the fictional Sample College, careers appointments can be booked through the Career Centre portal. Students can choose a resume review, a mock interview, or a general career planning session.',
  ],
};
