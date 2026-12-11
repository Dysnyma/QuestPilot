import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../../api';
import { queryKeys } from '../../../api/queryKeys';
import { useNavigate } from 'react-router-dom';
import { useQuestionBanks } from '../../../contexts/QuestionBankContext';

export const useWrongBook = () => {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { banks } = useQuestionBanks();

  const [selectedBankId, setSelectedBankId] = useState<number | null>(null);
  const [practiceCount, setPracticeCount] = useState(20);

  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);

  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);

  const {
    data: itemsPage,
    isFetching: fetchingItems,
    error: itemsError,
  } = useQuery({
    queryKey: queryKeys.wrongBook.items(selectedBankId, page, pageSize),
    queryFn: () => api.wrongBook.getItems(selectedBankId, { page, pageSize }),
  });

  const items = itemsPage?.data ?? [];
  const total = itemsPage?.total ?? 0;
  const totalPages = itemsPage?.totalPages ?? 0;
  const loadError = itemsError instanceof Error ? itemsError.message : null;
  const loading = fetchingItems;

  const invalidateItems = () => qc.invalidateQueries({ queryKey: ['wrongBook', 'items'] });

  const { mutateAsync: removeMutation } = useMutation({
    mutationFn: (questionId: number) => api.wrongBook.removeItem(questionId),
    onSuccess: invalidateItems,
  });

  const { mutateAsync: clearMutation } = useMutation({
    mutationFn: (bankId: number | null) => api.wrongBook.clear(bankId),
    onSuccess: invalidateItems,
  });

  const loadItems = (_bankId: number | null, targetPage = 1) => {
    setPage(targetPage);
  };

  const currentBankName = useMemo(() => {
    if (!selectedBankId) return '全部题库';
    return banks.find((b) => b.id === selectedBankId)?.name || `题库 ${selectedBankId}`;
  }, [banks, selectedBankId]);

  const startPractice = () => {
    const count = Math.max(1, Math.trunc(Number(practiceCount) || 20));
    navigate('/practice', { state: { wrongBankId: selectedBankId, wrongLimit: count } });
  };

  const handleRemoveItem = async (questionId: number) => {
    setRemovingId(questionId);
    try {
      await removeMutation(questionId);
    } catch (error) {
      console.error('移除错题失败:', error);
    } finally {
      setRemovingId(null);
    }
  };

  const handleClear = async () => {
    try {
      await clearMutation(selectedBankId);
    } catch (error) {
      console.error('清空错题本失败:', error);
    }
  };

  return {
    banks,
    selectedBankId,
    setSelectedBankId,
    practiceCount,
    setPracticeCount,
    items,
    total,
    page,
    setPage,
    totalPages,
    loading,
    loadError,
    clearDialogOpen,
    setClearDialogOpen,
    removingId,
    currentBankName,
    loadItems,
    startPractice,
    handleRemoveItem,
    handleClear,
  };
};

export type WrongBookState = ReturnType<typeof useWrongBook>;
