import WrongBookList from '../features/wrong-book/components/WrongBookList';
import { useWrongBook } from '../features/wrong-book/hooks/useWrongBook';

export default function WrongBook() {
  const state = useWrongBook();
  return <WrongBookList {...state} />;
}
