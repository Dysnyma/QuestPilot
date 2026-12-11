import type { QuestionBank } from '../../api';

export function practiceSubjectOptions(banks: QuestionBank[], catalog: string[] = []) {
  const names = [...new Set([...catalog, ...banks.map((bank) => bank.subject).filter(Boolean)])];
  const subjects = names.flatMap((name) =>
    name ? [{ value: 'subject:' + name, label: name }] : [],
  );
  subjects.sort((first, second) =>
    first.label.localeCompare(second.label, 'zh-CN', { numeric: true }),
  );
  return [
    { value: 'all', label: '全部科目' },
    ...subjects,
    ...(banks.some((bank) => !bank.subject) ? [{ value: 'subject:', label: '未归类的题库' }] : []),
  ];
}

export function subjectSelectValue(subject: string | null) {
  return subject === null ? 'all' : 'subject:' + subject;
}

export function subjectFromSelect(value: string) {
  return value === 'all' ? null : value.slice('subject:'.length);
}

export function matchesPracticeSubject(bank: QuestionBank, subject: string | null) {
  return subject === null || (bank.subject ?? '') === subject;
}

export function groupPracticeBanks(banks: QuestionBank[], field: 'subject' | 'chapter') {
  const groups = new Map<string, QuestionBank[]>();
  for (const bank of banks) {
    const name = bank[field] ?? '';
    const existing = groups.get(name);
    if (existing) existing.push(bank);
    else groups.set(name, [bank]);
  }
  return [...groups].sort(
    ([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, 'zh-CN', { numeric: true }),
  );
}
