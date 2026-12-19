import { imageSummary } from '../../../lib/questionImages';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { QuestionBank } from '../../../api';
import { ActionButton, SurfaceCard } from '../../../components/ui';
import { readFillGradingReports, setFillGradingReport } from '../../../lib/fillGradingReview';
import { toast } from 'sonner';

export default function FillGradingReview({ banks }: { banks: QuestionBank[] }) {
  const [reports, setReports] = useState(readFillGradingReports);
  if (!reports.length) return null;
  return (
    <SurfaceCard padding="p-4 sm:p-5" className="space-y-2">
      <h2 className="text-base font-semibold">填空判分待核查</h2>
      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {reports.map((report) => (
          <li
            key={report.questionId}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 break-words text-sm">{imageSummary(report.content)} </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {banks.find((bank) => bank.id === report.bankId)?.name ?? '原题库'}
              </p>
            </div>
            <Link
              to={
                '/question-preview?bankId=' + report.bankId + '&editQuestionId=' + report.questionId
              }
              className="rounded-lg px-2 py-1 text-sm font-semibold text-primary hover:underline"
            >
              编辑可接受答案
            </Link>
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => {
                try {
                  setReports(setFillGradingReport(report, false));
                } catch {
                  toast.error('无法移除核查标记');
                }
              }}
            >
              移除标记
            </ActionButton>
          </li>
        ))}
      </ul>
    </SurfaceCard>
  );
}
