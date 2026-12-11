export type FillGradingReport = { questionId: number; bankId: number; content: string };

const KEY = 'questpilot.fill-grading-reports';

export function readFillGradingReports(): FillGradingReport[] {
  try {
    const reports = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(reports)
      ? reports.filter(
          (row) =>
            Number.isSafeInteger(row?.questionId) &&
            Number.isSafeInteger(row?.bankId) &&
            typeof row?.content === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

export function setFillGradingReport(report: FillGradingReport, active: boolean) {
  const reports = readFillGradingReports().filter((row) => row.questionId !== report.questionId);
  const next = active ? [report, ...reports] : reports;
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
