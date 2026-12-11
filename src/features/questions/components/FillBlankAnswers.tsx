import { Field, TextareaInput } from '../../../components/ui';

type FillBlankAnswersProps = {
  blankCount: number;
  fillAnswers: string[];
  onUpdateFillAnswer: (index: number, value: string) => void;
};

const FillBlankAnswers = ({
  blankCount,
  fillAnswers,
  onUpdateFillAnswer,
}: FillBlankAnswersProps) => (
  <Field label="答案设置" required>
    {blankCount === 0 ? (
      <div className="rounded-2xl border border-dashed border-blue-200 bg-blue-50/70 px-4 py-5 text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-700/40 dark:text-gray-300">
        请在题干中插入空栏标记（点击"插入空栏"按钮）
      </div>
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          每行填写一种可接受答案，第一行作为主要参考答案。
        </p>
        {Array.from({ length: blankCount }).map((_, index) => (
          <label key={index} className="grid gap-1.5 text-sm font-medium">
            <span>第 {index + 1} 空的可接受答案</span>
            <TextareaInput
              rows={2}
              value={fillAnswers[index] || ''}
              onChange={(event) => onUpdateFillAnswer(index, event.target.value)}
              placeholder="每行一种答案"
              className="font-mono text-sm"
            />
          </label>
        ))}
      </div>
    )}
  </Field>
);

export default FillBlankAnswers;
