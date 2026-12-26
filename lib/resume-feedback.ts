export const ratings = {accurate:'Accurate', partial:'Partly accurate', incorrect:'Incorrect'};
export const reasons = {
  edit: {facts:'Changed facts', scope:'Edited too much', missed:'Missed my request', format:'Changed formatting', wording:'Poor wording'},
  match: {missed:'Missed a skill', falseMatch:'False match', partial:'Wrong partial credit', weight:'Wrong skill priority', high:'Score too high', low:'Score too low'},
};
export type Kind = keyof typeof reasons;
export type Rating = keyof typeof ratings;

export function parseFeedback(value:unknown) {
  if (!value || typeof value !== 'object') return null;
  const {id, kind, context, rating, reason} = value as Record<string,unknown>;
  if (typeof id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
      (kind !== 'edit' && kind !== 'match') || typeof context !== 'string' ||
      !(kind === 'edit' ? ['applied','mixed','discarded','skills'] : ['low','medium','high','unscored','review']).includes(context) ||
      typeof rating !== 'string' || !Object.hasOwn(ratings,rating)) return null;
  if (rating !== 'accurate' && (typeof reason !== 'string' || !Object.hasOwn(reasons[kind],reason))) return null;
  return {id,kind,context,rating,reason:rating === 'accurate' ? null : reason};
}
