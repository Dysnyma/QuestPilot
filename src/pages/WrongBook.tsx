import WrongBookList from '../features/wrong-book/components/WrongBookList';
import { useWrongBook } from '../features/wrong-book/hooks/useWrongBook';

const WrongBook = () => {
  const state = useWrongBook();
  return (
    <WrongBookList
      banks={state.banks}
      selectedBankId={state.selectedBankId}
      setSelectedBankId={state.setSelectedBankId}
      practiceCount={state.practiceCount}
      setPracticeCount={state.setPracticeCount}
      items={state.items}
      total={state.total}
      totalPages={state.totalPages}
      page={state.page}
      loading={state.loading}
      loadError={state.loadError}
      removingId={state.removingId}
      clearDialogOpen={state.clearDialogOpen}
      setClearDialogOpen={state.setClearDialogOpen}
      currentBankName={state.currentBankName}
      loadItems={state.loadItems}
      startPractice={state.startPractice}
      handleRemoveItem={state.handleRemoveItem}
      handleClear={state.handleClear}
    />
  );
};

export default WrongBook;
