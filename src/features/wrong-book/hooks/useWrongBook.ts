import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api, { removeFilteredWrongQuestions } from '../../../api';
import { useNavigate } from 'react-router-dom';
import { useQuestionBanks } from '../../../contexts/QuestionBankContext';
import { useNotebook } from '../../notebooks/filters';
import { readPracticeDraft, readPendingPracticeAttempt } from '../../practice/practiceDraft';

export const useWrongBook = () => {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { banks, loading: loadingBanks, error: bankError } = useQuestionBanks();
  const [practiceCount, setPracticeCount] = useState('20');
  const [{ busy, exam }] = useState(() => {
    const active = readPracticeDraft();
    return { busy: !!active || !!readPendingPracticeAttempt(), exam: !!active?.config };
  });
  const [clearIds, setClearIds] = useState<number[] | null>(null);
  const query = useQuery({
    queryKey: ['wrongBook', 'items', 'all'],
    queryFn: async () => {
      const first = await api.wrongBook.getItems(null, { page: 1, pageSize: 1000 });
      const entries = [...first.data];
      for (let page = 2; page <= first.totalPages; page++) {
        const next = await api.wrongBook.getItems(null, { page, pageSize: 1000 });
        entries.push(...next.data);
      }
      return entries;
    },
    enabled: !exam,
    staleTime: 0,
    gcTime: 0,
  });
  const byId = new Map(banks.map((b) => [b.id, b]));
  const list = useNotebook(
    'wrong',
    (query.data ?? []).map((item) => {
      const bank = byId.get(item.bankId);
      return {
        ...item,
        subject: bank?.subject ?? null,
        bankName: bank?.name ?? '题库 #' + item.bankId,
        content: item.question.content,
        questionType: item.question.type,
        count: item.wrongCount,
        date:
          item.lastWrongAt?.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, '$1T$2Z') ?? null,
      };
    }),
  );

  const removal = useMutation({
    mutationFn: async (ids: number[]) => {
      if (ids.length === 1) await api.wrongBook.removeItem(ids[0]);
      else await removeFilteredWrongQuestions(ids);
    },
    onSuccess: async () => {
      setClearIds(null);
      await qc.invalidateQueries({ queryKey: ['wrongBook'] });
    },
  });
  const loading = query.isPending || (loadingBanks && !banks.length);
  const loadError = bankError || (query.isError ? '错题加载失败，请稍后重试。' : null);
  const count = Math.min(Number(practiceCount), list.results.length);
  const canStart =
    !busy &&
    !removal.isPending &&
    Number.isInteger(Number(practiceCount)) &&
    count > 0 &&
    Number(practiceCount) <= 200;
  const startPractice = () => {
    if (!canStart) return;
    const firstBank = list.results[0].bankId;
    navigate('/practice', {
      state: {
        wrongBankId: list.results.every((q) => q.bankId === firstBank) ? firstBank : null,
        wrongQuestionIds: list.results.map((q) => q.questionId),
        wrongLimit: count,
      },
    });
  };
  return {
    list,
    loading,
    loadError,
    practiceCount,
    setPracticeCount,
    count,
    canStart,
    busy,
    exam,
    startPractice,
    clearIds,
    setClearIds,
    removal,
  };
};

export type WrongBookState = ReturnType<typeof useWrongBook>;
