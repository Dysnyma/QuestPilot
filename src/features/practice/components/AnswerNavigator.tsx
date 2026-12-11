import { Bookmark, Check, Circle, X } from 'lucide-react';
import type { QuestionType } from '../../../api/types';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { Progress } from '../../../components/ui/progress';

export type PaperQuestionStatus = {
  id: number;
  number: number;
  type: QuestionType;
  answered: boolean;
  marked: boolean;
  verdict?: 'correct' | 'incorrect';
};

const verdictStyles = {
  correct: { label: '正确', icon: Check },
  incorrect: { label: '错误', icon: X },
} as const;

const filters = [
  { key: 'all', label: '全部' },
  { key: 'unanswered', label: '未答' },
  { key: 'marked', label: '待回看' },
] as const;

export type AnswerFilter = (typeof filters)[number]['key'];

export default function AnswerNavigator({
  questions,
  answeredCount,
  markedCount,
  studying,
  showVerdicts,
  currentId,
  filter,
  onFilter,
  onJump,
}: {
  questions: PaperQuestionStatus[];
  answeredCount: number;
  markedCount: number;
  studying: boolean;
  showVerdicts: boolean;
  currentId?: number;
  filter: AnswerFilter;
  onFilter: (filter: AnswerFilter) => void;
  onJump: (id: number) => void;
}) {
  const activeFilter = studying ? 'all' : filter;
  const counts = {
    all: questions.length,
    unanswered: questions.length - answeredCount,
    marked: markedCount,
  };
  const visible = questions.filter((question) =>
    activeFilter === 'unanswered'
      ? !question.answered
      : activeFilter !== 'marked' || question.marked,
  );

  return (
    <>
      {!studying && (
        <div className="mb-4 space-y-2.5">
          <Progress
            aria-label="答题进度"
            value={answeredCount}
            max={questions.length}
            className="practice-progress"
          />
          <div
            role="group"
            aria-label="筛选答题卡"
            className="practice-nav-filters grid grid-cols-3 gap-1 rounded-lg p-1"
          >
            {filters.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === activeFilter}
                onClick={() => onFilter(key)}
                className="practice-nav-filter flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[0.8125rem] leading-tight transition-colors"
              >
                {label}
                <span className="tabular-nums">{counts[key]}</span>
              </button>
            ))}
          </div>
          {showVerdicts && (
            <ul aria-label="答题卡图例" className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {Object.entries(verdictStyles).map(([verdict, { label, icon: Icon }]) => (
                <li key={verdict} data-verdict={verdict} className="practice-nav-status">
                  <Icon size={13} aria-hidden="true" />
                  {label}
                </li>
              ))}
              <li className="practice-nav-status practice-nav-answered">
                <Circle size={10} aria-hidden="true" />
                已答未判
              </li>
            </ul>
          )}
        </div>
      )}
      {visible.length ? (
        <nav aria-label="答题卡题号" className="space-y-4">
          {Object.entries(TYPE_LABELS).map(([type, label]) => {
            const group = visible.filter((question) => question.type === type);
            if (!group.length) return null;
            const showAnswered = !studying && activeFilter === 'all';
            return (
              <section key={type} aria-label={label}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{label}</h3>
                  <span className="practice-meta text-[0.8125rem] tabular-nums">
                    {showAnswered
                      ? group.filter((question) => question.answered).length + ' / ' + group.length
                      : group.length + ' 题'}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {group.map(({ id, number, answered, marked, verdict }) => {
                    const status = verdict ? verdictStyles[verdict] : undefined;
                    const Icon = status?.icon ?? Circle;
                    const label = status?.label ?? (answered ? '已答' : '未答');
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-label={
                          '跳到第 ' +
                          number +
                          ' 题' +
                          (studying ? '' : '，' + label) +
                          (marked ? '，已标记' : '')
                        }
                        title={studying ? undefined : label + (marked ? ' · 待回看' : '')}
                        aria-current={id === currentId ? 'step' : undefined}
                        onClick={() => onJump(id)}
                        data-answered={answered || undefined}
                        data-verdict={verdict}
                        data-marked={marked || undefined}
                        className="practice-nav-number relative grid min-h-10 place-items-center rounded-md text-[0.8125rem] font-semibold tabular-nums transition-colors"
                      >
                        {number}
                        {answered && !studying && (
                          <Icon
                            size={10}
                            aria-hidden="true"
                            className="absolute left-0.5 top-0.5"
                          />
                        )}
                        {marked && (
                          <Bookmark
                            size={9}
                            aria-hidden="true"
                            className="practice-marked-icon absolute right-0.5 top-0.5 fill-current"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </nav>
      ) : (
        <p role="status" className="practice-meta text-sm leading-5">
          {activeFilter === 'unanswered' ? '所有题目均已作答。' : '暂无标记待回看的题目。'}
        </p>
      )}
    </>
  );
}
