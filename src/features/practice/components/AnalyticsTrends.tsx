import { BarChart3, Target } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PracticeAnalytics } from '../../../api/types';
import { ChartCard, SurfaceCard } from '../../../components/ui';
import { accuracy, duration, percent } from '../analytics';

const accuracyColor = 'var(--analytics-chart-blue)';
const responseColor = 'var(--analytics-chart-violet)';
const timeColor = 'var(--analytics-chart-teal)';
const gridColor = 'var(--analytics-edge)';
const tick = { fill: 'var(--analytics-muted)', fontSize: 13 };
const margin = { top: 8, right: 12, bottom: 0, left: 0 };
const tooltipStyle = {
  contentStyle: {
    border: '1px solid var(--slate-7)',
    borderRadius: '0.5rem',
    backgroundColor: 'var(--analytics-panel)',
    color: 'var(--analytics-ink)',
  },
  itemStyle: { color: 'var(--analytics-ink)' },
};

type LegendItem = { label: string; color: string; kind?: 'dashed' | 'bar' };

function ChartLegend({ label, items }: { label: string; items: LegendItem[] }) {
  return (
    <ul aria-label={label} className="analytics-legend">
      {items.map(({ label, color, kind }) => (
        <li key={label} className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="analytics-legend-mark shrink-0"
            style={{ color }}
            data-dashed={kind === 'dashed' || undefined}
            data-bar={kind === 'bar' || undefined}
          />
          {label}
        </li>
      ))}
    </ul>
  );
}

export default function AnalyticsTrends({ stats }: { stats: PracticeAnalytics }) {
  const series = stats.days.map(({ day, activity, answers }) => ({
    day,
    completed: activity.completed,
    minutes: Math.round(activity.durationMs / 6000) / 10,
    accuracy: percent(answers.correct, answers.graded),
    completion: percent(answers.answered, answers.seen),
  }));
  return (
    <>
      <div className="analytics-charts">
        <ChartCard title="每日正确率与作答率" icon={Target} className="analytics-trend">
          <ChartLegend
            label="答题趋势图例"
            items={[
              { label: '客观题正确率', color: accuracyColor },
              { label: '作答率', color: responseColor, kind: 'dashed' },
            ]}
          />
          <div role="group" aria-label="答题趋势图" className="h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={margin}>
                <CartesianGrid strokeDasharray="3 4" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="day"
                  tickFormatter={(day) => day.slice(5)}
                  minTickGap={18}
                  tick={tick}
                  tickMargin={8}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  unit="%"
                  tick={tick}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                />
                <Tooltip {...tooltipStyle} formatter={(value: number) => value + '%'} />
                <Line
                  dataKey="accuracy"
                  name="客观题正确率"
                  stroke={accuracyColor}
                  strokeWidth={2.5}
                  dot={series.length <= 14}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="completion"
                  name="作答率"
                  stroke={responseColor}
                  strokeDasharray="6 4"
                  strokeWidth={2.5}
                  dot={
                    series.length <= 14 && {
                      r: 3,
                      strokeDasharray: 'none',
                      fill: 'var(--analytics-panel)',
                    }
                  }
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        <ChartCard title="每日练习用时与场次" icon={BarChart3} className="analytics-trend">
          <ChartLegend
            label="用时与场次图例"
            items={[
              { label: '用时（左轴 · 分钟）', color: timeColor, kind: 'bar' },
              { label: '场次（右轴 · 场）', color: accuracyColor },
            ]}
          />
          <div role="group" aria-label="用时与场次图" className="h-64 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={margin}>
                <CartesianGrid strokeDasharray="3 4" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="day"
                  tickFormatter={(day) => day.slice(5)}
                  minTickGap={18}
                  tick={tick}
                  tickMargin={8}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  yAxisId="time"
                  unit=" 分"
                  tick={tick}
                  tickLine={false}
                  axisLine={false}
                  width={47}
                />
                <YAxis
                  yAxisId="sessions"
                  orientation="right"
                  unit=" 场"
                  allowDecimals={false}
                  tick={tick}
                  tickLine={false}
                  axisLine={false}
                  width={47}
                />
                <Tooltip
                  {...tooltipStyle}
                  formatter={(value: number, name: string) => [
                    value + (name === '用时' ? ' 分钟' : ' 场'),
                    name,
                  ]}
                />
                <Bar
                  yAxisId="time"
                  dataKey="minutes"
                  name="用时"
                  fill="var(--teal-5)"
                  stroke={timeColor}
                  strokeWidth={1}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="sessions"
                  dataKey="completed"
                  name="完成场次"
                  stroke={accuracyColor}
                  strokeWidth={2.5}
                  dot={series.length <= 14}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>
      <SurfaceCard padding="p-4">
        <details>
          <summary className="cursor-pointer text-sm font-semibold">展开每日数据</summary>
          <div className="analytics-table-viewport mt-3 max-h-80">
            <table className="analytics-table whitespace-nowrap text-left tabular-nums">
              <thead className="sticky top-0">
                <tr>
                  {['日期', '完成场次', '主动退出', '用时', '已答题次', '客观正确率'].map(
                    (label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {[...stats.days].reverse().map(({ day, activity, answers }) => (
                  <tr key={day}>
                    <th scope="row" className="font-medium">
                      {day}
                    </th>
                    <td>{activity.completed}</td>
                    <td>{activity.abandoned}</td>
                    <td>{duration(activity.durationMs)}</td>
                    <td>{answers.answered}</td>
                    <td>{accuracy(answers)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </SurfaceCard>
    </>
  );
}
