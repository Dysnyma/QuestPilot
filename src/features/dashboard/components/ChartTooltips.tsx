type TooltipEntry = {
  payload: {
    accuracy: number;
    fullDate: string;
    time: string;
    index: number;
    totalQuestions: number;
    correctCount: number;
  };
};

type TooltipProps = {
  active?: boolean;
  payload?: TooltipEntry[];
};

export function AccuracyTooltip({ active, payload }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const data = payload[0].payload;

  return (
    <div className="dashboard-tooltip min-w-40 rounded-lg px-3.5 py-3">
      <p className="dashboard-muted text-[0.8125rem]">
        {data.fullDate} {data.time}
      </p>
      <div className="mt-2 flex items-end gap-2">
        <span className="dashboard-accent text-xl font-bold tabular-nums">{data.accuracy}%</span>
        <span className="dashboard-muted pb-0.5 text-[0.8125rem]">第 {data.index} 次练习</span>
      </div>
      {data.totalQuestions > 0 && (
        <p className="dashboard-muted mt-2 text-[0.8125rem]">
          答对 <span className="dashboard-accent font-semibold">{data.correctCount}</span> /{' '}
          {data.totalQuestions} 题
        </p>
      )}
    </div>
  );
}

type PieEntry = { name: string; value: number };
type PieTooltipProps = { active?: boolean; payload?: PieEntry[] };

export function PieTooltip({ active, payload }: PieTooltipProps) {
  if (!active || !payload?.length) return null;
  const data = payload[0];

  return (
    <div className="dashboard-tooltip rounded-lg px-3.5 py-2.5 text-sm">
      <p className="font-semibold">{data.name}</p>
      <p className="dashboard-muted mt-1">数量：{data.value}</p>
    </div>
  );
}
