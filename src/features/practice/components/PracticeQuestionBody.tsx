import { memo, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { CheckCircle, XCircle } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { countFillBlanks, fillAnswerVariants } from '../../../lib/fillBlank';
import CodeAwareText from '../../../components/CodeAwareText';
import { ActionButton, AlertBanner, TextareaInput, TextInput } from '../../../components/ui';
import type { PracticeAnswerValue, PracticeQuestion } from '../../../types/viewModels';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { hasExamAnswer, normalizeFillAnswer } from '../../../lib/practiceHelpers';
import type { PracticeState } from '../hooks/usePractice';

function ChoiceRow({
  name,
  multiple = false,
  selected,
  disabled,
  result,
  onChange,
  children,
}: {
  name: string;
  multiple?: boolean;
  selected: boolean;
  disabled: boolean;
  result?: 'correct' | 'wrong';
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label
      data-selected={selected || undefined}
      data-disabled={disabled || undefined}
      data-result={result}
      className={cn(
        'practice-choice flex min-h-[2.875rem] items-start gap-3 rounded-lg px-3.5 py-2.5 transition-colors',
        !disabled && 'cursor-pointer',
      )}
    >
      <input
        name={name}
        type={multiple ? 'checkbox' : 'radio'}
        checked={selected}
        disabled={disabled}
        onChange={onChange}
        className="mt-1 size-[1.125rem] shrink-0"
      />
      <span className="practice-choice-body min-w-0 flex-1">{children}</span>
      {result === 'correct' && (
        <CheckCircle
          aria-hidden="true"
          size={17}
          className="practice-choice-result mt-1 shrink-0"
        />
      )}
      {result === 'wrong' && (
        <XCircle aria-hidden="true" size={17} className="practice-choice-result mt-1 shrink-0" />
      )}
    </label>
  );
}

const choiceDirection: Record<string, number | undefined> = {
  ArrowUp: -1,
  ArrowLeft: -1,
  ArrowDown: 1,
  ArrowRight: 1,
};

type QuestionBodyProps = Pick<PracticeState, 'handleFillAnswer' | 'toggleMultipleAnswer'> & {
  question: PracticeQuestion;
  answer?: PracticeAnswerValue;
  number: number;
  sourceBank?: string;
  submitted: boolean;
  showResult: boolean;
  handleAnswer: (questionId: number, answer: string) => void;
  onCheck?: (...args: Parameters<PracticeState['checkAnswer']>) => void;
  automaticFeedback: boolean;
  studying: boolean;
  manualReview: boolean;
  correct: boolean;
};

const PracticeQuestionBody = memo(function PracticeQuestionBody({
  question,
  answer,
  number,
  sourceBank,
  submitted,
  showResult,
  onCheck,
  automaticFeedback,
  studying,
  manualReview,
  correct,
  handleAnswer,
  handleFillAnswer,
  toggleMultipleAnswer,
}: QuestionBodyProps) {
  const blankCount =
    question.type === 'fill' ? countFillBlanks(question.content, question.sourceMeta) : 0;
  const fillValues = normalizeFillAnswer(answer, blankCount);
  const fillCorrectValues =
    showResult && question.type === 'fill' ? fillAnswerVariants(question) : [];
  const groupName = 'practice-answer-' + question.id;
  const answered = hasExamAnswer(answer);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const focusFeedback = useRef(false);
  const automaticHintId = groupName + '-hint';

  useLayoutEffect(() => {
    if (showResult && focusFeedback.current) {
      focusFeedback.current = false;
      feedbackRef.current?.focus();
    }
  }, [showResult]);

  // In a one-click flow, keyboard browsing must be separate from committing a choice.
  const handleChoiceKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const input = event.target;
    if (
      !(input instanceof HTMLInputElement) ||
      input.type !== 'radio' ||
      input.disabled ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;

    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat && !input.checked) {
        focusFeedback.current = true;
        input.click();
      }
      return;
    }

    const offset = choiceDirection[event.key];
    if (!offset) return;
    event.preventDefault();
    const radios = Array.from(
      event.currentTarget.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    );
    radios[(radios.indexOf(input) + offset + radios.length) % radios.length]?.focus();
  };

  const automaticChoiceProps =
    automaticFeedback && !submitted
      ? { onKeyDown: handleChoiceKey, 'aria-describedby': automaticHintId }
      : undefined;
  let choiceKeys = '';
  if (showResult && onCheck && !manualReview) {
    if (question.type === 'boolean') choiceKeys = question.answer;
    if (question.type === 'single' || question.type === 'multiple') {
      const correctIds = question.answer.split('|');
      choiceKeys =
        question.options
          ?.flatMap((option, index) =>
            correctIds.includes(option.id) ? [String.fromCharCode(65 + index)] : [],
          )
          .join('、') ?? '';
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="practice-meta text-sm font-semibold">第 {number} 题</span>
        <span className="practice-type-badge">{TYPE_LABELS[question.type]}</span>
        {sourceBank && (
          <span className="practice-meta min-w-0 break-words text-xs">来源题库 · {sourceBank}</span>
        )}
        {automaticFeedback && !submitted && (
          <span id={automaticHintId} className="practice-meta text-xs">
            选中即核对并锁定作答
            <span className="sr-only">。用方向键浏览，按空格或回车作答。</span>
          </span>
        )}
      </div>

      <div className="practice-stem min-w-0 overflow-x-auto">
        <CodeAwareText text={question.content} />
        {question.code && (
          <pre className="mt-3 overflow-auto whitespace-pre rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
            <code>{question.code}</code>
          </pre>
        )}
      </div>

      {(question.type === 'single' || question.type === 'multiple') && question.options && (
        <div
          role="group"
          aria-label={'第 ' + number + ' 题选项'}
          className="space-y-2"
          {...automaticChoiceProps}
        >
          {question.options.map((option, index) => {
            const multiple = question.type === 'multiple';
            const selected = multiple
              ? Array.isArray(answer) && answer.includes(option.id)
              : answer === option.id;
            const correctOption = multiple
              ? question.answer.split('|').includes(option.id)
              : question.answer === option.id;
            return (
              <ChoiceRow
                key={option.id}
                name={groupName}
                multiple={multiple}
                selected={selected}
                disabled={submitted}
                result={
                  showResult && !manualReview
                    ? correctOption
                      ? 'correct'
                      : selected
                        ? 'wrong'
                        : undefined
                    : undefined
                }
                onChange={() =>
                  multiple
                    ? toggleMultipleAnswer(question.id, option.id)
                    : handleAnswer(question.id, option.id)
                }
              >
                <span className="flex min-w-0 items-start gap-3">
                  <span className="practice-choice-key inline-grid size-6 shrink-0 place-items-center rounded text-sm font-semibold">
                    {String.fromCharCode(65 + index)}
                  </span>
                  <CodeAwareText text={option.text} className="min-w-0 flex-1 overflow-x-auto" />
                </span>
              </ChoiceRow>
            );
          })}
        </div>
      )}

      {question.type === 'boolean' && (
        <div
          role="group"
          aria-label={'第 ' + number + ' 题选项'}
          className="grid gap-2 sm:grid-cols-2"
          {...automaticChoiceProps}
        >
          {['正确', '错误'].map((option) => {
            const selected = answer === option;
            const correctOption = question.answer === option;
            return (
              <ChoiceRow
                key={option}
                name={groupName}
                selected={selected}
                disabled={submitted}
                result={
                  showResult && !manualReview
                    ? correctOption
                      ? 'correct'
                      : selected
                        ? 'wrong'
                        : undefined
                    : undefined
                }
                onChange={() => handleAnswer(question.id, option)}
              >
                {option}
              </ChoiceRow>
            );
          })}
        </div>
      )}

      {question.type === 'fill' && (
        <div className="space-y-3">
          {blankCount > 0 &&
            Array.from({ length: blankCount }).map((_, index) => (
              <div
                key={index}
                className="grid gap-2 sm:grid-cols-[84px_minmax(0,1fr)] sm:items-center"
              >
                <span className="practice-meta text-sm font-semibold">第 {index + 1} 空</span>
                <TextInput
                  aria-label={'第 ' + (index + 1) + ' 空'}
                  value={fillValues[index] || ''}
                  onChange={(e) => handleFillAnswer(question.id, blankCount, index, e.target.value)}
                  disabled={submitted}
                  className="text-base"
                  placeholder="请输入答案..."
                />
              </div>
            ))}
        </div>
      )}

      {(question.type === 'short' || question.type === 'coding') && (
        <div className="space-y-3">
          <TextareaInput
            value={typeof answer === 'string' ? answer : ''}
            onChange={(e) => handleAnswer(question.id, e.target.value)}
            disabled={submitted}
            placeholder={question.type === 'coding' ? '输入代码和手推输出' : '请输入答案'}
            aria-label={question.type === 'coding' ? '代码和手推输出' : '简答题答案'}
            className={
              question.type === 'coding' ? 'font-mono text-[0.9375rem] leading-6' : 'text-base'
            }
            autoCapitalize="off"
            spellCheck={false}
            rows={question.type === 'coding' ? 10 : 5}
          />
        </div>
      )}

      {onCheck && (!automaticFeedback || (answered && !submitted)) && (
        <div className="practice-feedback-actions flex flex-wrap items-center gap-2.5 border-t pt-3">
          <ActionButton
            size="sm"
            variant={submitted ? 'secondary' : 'primary'}
            disabled={!answered}
            aria-disabled={submitted || undefined}
            onClick={() => {
              if (!submitted) onCheck(question, answer);
            }}
          >
            {submitted ? '已检查' : '检查本题'}
          </ActionButton>
          {!submitted && <span className="practice-meta text-xs">确认作答后查看答案</span>}
        </div>
      )}

      <div
        ref={feedbackRef}
        tabIndex={automaticFeedback && showResult ? -1 : undefined}
        aria-live={onCheck ? 'polite' : undefined}
        className={onCheck && !showResult ? 'sr-only' : 'empty:hidden'}
      >
        {showResult && !studying && !manualReview && (
          <div
            data-correct={answered ? correct : undefined}
            className="practice-verdict flex items-center gap-2 text-sm font-semibold"
          >
            {answered &&
              (correct ? (
                <CheckCircle size={18} aria-hidden="true" />
              ) : (
                <XCircle size={18} aria-hidden="true" />
              ))}
            {answered ? (correct ? '回答正确' : '回答错误') : '未作答'}
          </div>
        )}
        {showResult && manualReview && !question.answer.trim() && (
          <p className="practice-meta text-sm">待补参考答案</p>
        )}
        {showResult && manualReview && !studying && !!question.answer.trim() && (
          <p className="practice-meta text-sm">对照参考答案自评</p>
        )}
      </div>

      {choiceKeys && (
        <p className="practice-meta text-sm">
          <strong>参考答案</strong> {choiceKeys}
        </p>
      )}

      {showResult && question.type === 'fill' && !manualReview && (
        <AlertBanner type="info" title="参考答案">
          {fillCorrectValues.map((variants, index) => (
            <p key={index} className="break-words">
              第 {index + 1} 空：
              {variants.map((value, variant) => (
                <span key={variant}>
                  {variant > 0 && ' 或 '}
                  <code className="whitespace-pre-wrap">{value}</code>
                </span>
              ))}
            </p>
          ))}
        </AlertBanner>
      )}

      {showResult &&
        (question.type === 'short' || question.type === 'coding') &&
        question.answer.trim() && (
          <AlertBanner type="info" title="参考答案">
            <CodeAwareText text={question.answer} className="bg-transparent p-0" />
          </AlertBanner>
        )}

      {showResult && question.analysis && (
        <AlertBanner type="info" title="解析">
          <CodeAwareText text={question.analysis} className="bg-transparent p-0" />
        </AlertBanner>
      )}
    </div>
  );
});

export default PracticeQuestionBody;
