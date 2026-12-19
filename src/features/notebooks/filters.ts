import { useEffect, useState } from 'react';
import type { QuestionType } from '../../api/types';
import { TYPE_LABELS } from '../../lib/questionLabels';

export type NotebookRow = {
  subject: string | null;
  bankId: number;
  bankName: string;
  questionId: number;
  questionType: QuestionType;
  content: string;
  count: number;
  date: string | null;
};

type Filters = {
  subject: string | null;
  bankIds: number[];
  types: QuestionType[];
  search: string;
  repeat: boolean;
  sort: 'count' | 'recent';
  page: number;
};

type Book = 'wrong' | 'marked';
const defaults = (book: Book): Filters => ({
  subject: null,
  bankIds: [],
  types: [],
  search: '',
  repeat: false,
  sort: book === 'wrong' ? 'recent' : 'count',
  page: 1,
});

// Remember the two lists independently during this app session, without persisting searches to disk.
const remembered: Partial<Record<Book, Filters>> = {};
const byName = (a: string, b: string) => a.localeCompare(b, 'zh-CN', { numeric: true });

export function useNotebook<T extends NotebookRow>(book: Book, rows: T[], pageSize = 10) {
  const [filters, setFilters] = useState(() => remembered[book] ?? defaults(book));
  useEffect(() => {
    remembered[book] = filters;
  }, [book, filters]);

  const { subject, bankIds, types, search, repeat, sort } = filters;
  const subjects = new Map<string, number>();
  const banks = new Map<number, { id: number; label: string; count: number }>();
  const typeCounts = new Map<QuestionType, number>();
  const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = rows.filter((row) => {
    const name = row.subject ?? '';
    subjects.set(name, (subjects.get(name) ?? 0) + 1);
    if (subject !== null && subject !== name) return false;
    const bank = banks.get(row.bankId) ?? {
      id: row.bankId,
      label: subject === null ? (name || '未归类') + ' · ' + row.bankName : row.bankName,
      count: 0,
    };
    bank.count++;
    banks.set(row.bankId, bank);
    if (bankIds.length && !bankIds.includes(row.bankId)) return false;
    typeCounts.set(row.questionType, (typeCounts.get(row.questionType) ?? 0) + 1);
    if (types.length && !types.includes(row.questionType)) return false;
    if (!terms.length) return true;
    const text = [name, row.bankName, TYPE_LABELS[row.questionType], row.content]
      .join(' ')
      .toLowerCase();
    return terms.every((term) =>
      /^#\d+$/.test(term)
        ? row.questionId === Number(term.slice(1))
        : text.includes(term) || String(row.questionId).includes(term),
    );
  });
  const repeated = matches.filter((row) => row.count >= 2);
  const results = (repeat ? repeated : matches).sort((a, b) => {
    const frequency = b.count - a.count;
    const recency = (b.date ?? '').localeCompare(a.date ?? '');
    return (
      (sort === 'count' ? frequency || recency : recency || frequency) ||
      a.questionId - b.questionId
    );
  });
  const pages = Math.ceil(results.length / pageSize);
  const page = Math.max(1, Math.min(filters.page, pages));
  const visible = results.slice((page - 1) * pageSize, page * pageSize);
  const change = (patch: Partial<Filters>) => setFilters((old) => ({ ...old, page: 1, ...patch }));
  const reset = () => setFilters(defaults(book));
  const selectSubject = (value: string | null) => {
    if (subject !== value) setFilters({ ...defaults(book), subject: value, sort });
  };
  return {
    book,
    filters,
    change,
    reset,
    selectSubject,
    results,
    visible,
    pages,
    page,
    total: rows.length,
    repeated: repeated.length,
    typeCounts,
    subjects: [...subjects].sort(([a], [b]) => byName(a, b)),
    banks: [...banks.values()].sort((a, b) => byName(a.label, b.label)),
  };
}

export type Notebook = ReturnType<typeof useNotebook>;
