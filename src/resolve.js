export function findCorpus(corpora, id) {
  return (corpora || []).find((c) => c.id === id) || null;
}

export function findWeek(corpus, start, end) {
  if (!corpus) return null;
  return corpus.weeks.find((w) => w.start === start && w.end === (end || start)) || null;
}
