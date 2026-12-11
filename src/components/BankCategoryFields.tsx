import { useId } from 'react';
import type { QuestionBank } from '../api';
import { TextInput } from './ui';
import { useSubjects } from '../features/question-preview/hooks/useSubjects';

type Category = { subject: string; chapter: string };

const BankCategoryFields = ({
  banks,
  value,
  onChange,
}: {
  banks: QuestionBank[];
  value: Category;
  onChange: (value: Category) => void;
}) => {
  const id = useId();
  const { data: registeredSubjects } = useSubjects();
  const subjects = [
    ...new Set([
      ...(registeredSubjects ?? []),
      ...banks.flatMap((bank) => (bank.subject ? [bank.subject] : [])),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const chapters = [
    ...new Set(
      banks.flatMap((bank) =>
        bank.subject === value.subject.trim() && bank.chapter ? [bank.chapter] : [],
      ),
    ),
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-semibold">
        <span>科目</span>
        <TextInput
          list={id + '-subjects'}
          maxLength={50}
          value={value.subject}
          placeholder="选择或输入科目"
          onChange={(event) => onChange({ ...value, subject: event.target.value })}
        />
        <datalist id={id + '-subjects'}>
          {subjects.map((subject) => (
            <option key={subject} value={subject} />
          ))}
        </datalist>
      </label>
      <label className="space-y-1 text-sm font-semibold">
        <span>章节</span>
        <TextInput
          list={id + '-chapters'}
          maxLength={50}
          value={value.chapter}
          disabled={!value.subject.trim()}
          placeholder="选择或输入章节"
          onChange={(event) => onChange({ ...value, chapter: event.target.value })}
        />
        <datalist id={id + '-chapters'}>
          {chapters.map((chapter) => (
            <option key={chapter} value={chapter} />
          ))}
        </datalist>
      </label>
    </div>
  );
};

export default BankCategoryFields;
