import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PracticeAnalytics, PracticeAttemptMode, QuestionType } from '../../../api/types';
import { SelectInput, SurfaceCard } from '../../../components/ui';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import { accuracy, MODE_LABELS, rate } from '../analytics';

const dimensionLabels = {
  byType: '按题型',
  byBank: '按题库',
  bySubject: '按科目',
  byChapter: '按章节',
  byMode: '按练习模式',
};
type Dimension = keyof typeof dimensionLabels;

export default function AnalyticsBreakdown({ stats }: { stats: PracticeAnalytics }) {
  const [dimension, setDimension] = useState<Dimension>('byType');
  const [sort, setSort] = useState('name');
  const rows = stats[dimension]
    .map((row) => ({
      ...row,
      name:
        dimension === 'byType'
          ? (TYPE_LABELS[row.key as QuestionType] ?? row.label)
          : dimension === 'byMode'
            ? (MODE_LABELS[row.key as PracticeAttemptMode] ?? row.label)
            : row.label,
    }))
    .sort((a, b) => {
      if (sort === 'volume') return b.answers.seen - a.answers.seen;
      if (sort === 'accuracy')
        return (
          (a.answers.graded ? a.answers.correct / a.answers.graded : 2) -
          (b.answers.graded ? b.answers.correct / b.answers.graded : 2)
        );
      return a.name.localeCompare(b.name, 'zh-CN');
    });

  return (
    <SurfaceCard padding="p-4 sm:p-5" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="analytics-section-title">分类表现</h2>
        <div className="flex flex-wrap gap-2">
          <SelectInput
            aria-label="分类维度"
            value={dimension}
            onChange={(event) => setDimension(event.target.value as Dimension)}
          >
            {Object.entries(dimensionLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            aria-label="分类排序"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="name">按名称</option>
            <option value="volume">题量从多到少</option>
            <option value="accuracy">客观正确率从低到高</option>
          </SelectInput>
        </div>
      </header>
      <div className="analytics-table-viewport">
        <table className="analytics-table whitespace-nowrap text-left tabular-nums">
          <thead>
            <tr>
              {[
                dimensionLabels[dimension].slice(1),
                '完成场次',
                '做过题次',
                '作答率',
                '客观正确率',
                '答错',
                '漏答',
                '待自评',
                '已评得分率',
              ].map((label) => (
                <th className="px-3 py-2 font-semibold" key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, name, completed, answers }) => (
              <tr key={key}>
                <th className="min-w-28 px-3 py-3 text-left font-medium" scope="row">
                  {dimension === 'byBank' ? (
                    <Link className="text-primary hover:underline" to={'/practice-history/' + key}>
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </th>
                <td className="px-3 py-3">{completed}</td>
                <td className="px-3 py-3">{answers.seen}</td>
                <td className="px-3 py-3">{rate(answers.answered, answers.seen)}</td>
                <td className="px-3 py-3">{accuracy(answers)}</td>
                <td className="px-3 py-3">{answers.incorrect}</td>
                <td className="px-3 py-3">{answers.unanswered}</td>
                <td className="px-3 py-3">{answers.pendingSelf}</td>
                <td className="px-3 py-3">{rate(answers.earnedPoints, answers.gradedPoints)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SurfaceCard>
  );
}
