import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Database,
  Files,
  History,
  Loader2,
  PieChart as PieChartIcon,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  ActionButton,
  AlertBanner,
  ChartCard,
  PageHeader,
  SelectInput,
  StatCard,
  SurfaceCard,
  TimelineLog,
} from '../components/ui';
import { TYPE_LABELS } from '../lib/questionLabels';
import ContinuePractice from '../features/dashboard/components/ContinuePractice';
import FillGradingReview from '../features/dashboard/components/FillGradingReview';
import TodayReview from '../features/dashboard/components/TodayReview';
import { AccuracyTooltip, PieTooltip } from '../features/dashboard/components/ChartTooltips';
import {
  TYPE_ORDER,
  formatOperationTime,
  formatNumber,
  useDashboard,
} from '../features/dashboard/hooks/useDashboard';
import '../features/dashboard/dashboard.css';

const TYPE_COLORS = [
  'var(--blue-9)',
  'var(--green-9)',
  'var(--amber-9)',
  'var(--violet-9)',
  'var(--teal-9)',
  'var(--red-9)',
];

const GRID_COLOR = 'var(--dash-edge)';
const AREA_TICK = { fontSize: 13, fill: 'var(--dash-muted)' };
const TREND_COLOR = 'var(--dash-accent)';

const Dashboard = () => {
  const {
    banks,
    loading,
    error,
    dashboardStats,
    operationLogs,
    selectedBankId,
    setSelectedBankId,
    setIsBankManuallySelected,
    loadingRecords,
    trendBanks,
    selectedTypeBankId,
    setSelectedTypeBankId,
    typeDistribution,
    totalPracticeCount,
    practiceChartData,
  } = useDashboard();

  const stats = [
    { title: '总题目数', value: dashboardStats.totalQuestions, icon: Files },
    { title: '今日新增', value: dashboardStats.todayQuestions, icon: CalendarPlus },
    { title: '本周新增', value: dashboardStats.weekQuestions, icon: CalendarRange },
    { title: '练习次数', value: totalPracticeCount, icon: History },
  ];
  const typeRows = TYPE_ORDER.map((type, index) => ({
    type,
    name: TYPE_LABELS[type as keyof typeof TYPE_LABELS],
    value: typeDistribution.find((item) => item.type === type)?.count ?? 0,
    color: TYPE_COLORS[index],
  }));
  const chartData = typeRows.filter((type) => type.value > 0);
  const distributionTotal = selectedTypeBankId
    ? typeRows.reduce((total, row) => total + row.value, 0)
    : dashboardStats.totalQuestions;
  const slices = chartData.length
    ? chartData
    : [{ type: 'empty', name: '暂无题目', value: 1, color: 'var(--slate-4)' }];
  const today = new Date()
    .toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    .replace(/\//g, '-');

  if (loading) {
    return (
      <SurfaceCard className="flex min-h-48 items-center justify-center gap-2" padding="p-6">
        <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
        <span role="status">正在加载数据看板…</span>
      </SurfaceCard>
    );
  }

  if (error) {
    return (
      <SurfaceCard className="space-y-4" padding="p-6">
        <AlertBanner type="danger" title="数据加载失败">
          {error}
        </AlertBanner>
        <ActionButton icon={RefreshCw} onClick={() => window.location.reload()}>
          重新加载
        </ActionButton>
      </SurfaceCard>
    );
  }

  return (
    <div className="dashboard-page space-y-5">
      <PageHeader
        title="数据看板"
        actions={
          <>
            <time
              dateTime={today}
              className="dashboard-date inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm tabular-nums"
            >
              <CalendarDays size={16} aria-hidden="true" />
              {today}
            </time>
            <Link
              to="/practice-stats"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-semibold text-white hover:bg-primary-hover focus-visible:outline-primary"
            >
              <TrendingUp size={16} aria-hidden="true" /> 学习统计
            </Link>
          </>
        }
      />

      <dl aria-label="学习指标" className="dashboard-metrics">
        {stats.map(({ title, value, icon }) => (
          <StatCard key={title} title={title} value={formatNumber(value)} icon={icon} />
        ))}
      </dl>

      <ContinuePractice banks={banks} />
      <FillGradingReview banks={banks} />
      <TodayReview />

      <div className="dashboard-charts">
        <ChartCard
          className="dashboard-chart min-w-0"
          title="练习正确率趋势"
          icon={TrendingUp}
          action={
            <SelectInput
              aria-label="正确率趋势题库"
              value={selectedBankId ?? ''}
              onChange={(event) => {
                setIsBankManuallySelected(true);
                setSelectedBankId(Number(event.target.value) || null);
              }}
              className="h-10 min-h-10 max-w-full rounded-lg sm:w-44"
            >
              <option value="">选择题库</option>
              {trendBanks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name}
                </option>
              ))}
            </SelectInput>
          }
        >
          {loadingRecords ? (
            <div
              className="dashboard-muted flex h-[15.5rem] items-center justify-center"
              role="status"
            >
              正在加载练习记录…
            </div>
          ) : practiceChartData.length === 0 ? (
            <div className="dashboard-empty flex h-[15.5rem] flex-col items-center justify-center gap-2 rounded-lg px-4 text-center">
              <TrendingUp size={24} className="dashboard-accent" aria-hidden="true" />
              <p className="text-sm font-semibold">暂无练习记录</p>
              <p className="text-sm">提交一次练习后，这里会显示正确率趋势。</p>
            </div>
          ) : (
            <div className="h-[15.5rem] min-w-0" role="group" aria-label="练习正确率折线图">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={practiceChartData}
                  margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke={GRID_COLOR} strokeDasharray="3 4" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={AREA_TICK}
                    axisLine={{ stroke: GRID_COLOR }}
                    tickLine={false}
                    minTickGap={16}
                    tickMargin={8}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tick={AREA_TICK}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(number) => number + '%'}
                    width={52}
                  />
                  <Tooltip cursor={{ stroke: 'var(--blue-8)' }} content={<AccuracyTooltip />} />
                  <Line
                    type="monotone"
                    dataKey="accuracy"
                    stroke={TREND_COLOR}
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: 'var(--dash-panel)', stroke: TREND_COLOR, strokeWidth: 2 }}
                    activeDot={{
                      r: 5,
                      fill: TREND_COLOR,
                      stroke: 'var(--dash-panel)',
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          className="dashboard-chart min-w-0"
          title="题型分布"
          icon={PieChartIcon}
          action={
            <SelectInput
              aria-label="题型分布题库"
              value={selectedTypeBankId ?? ''}
              onChange={(event) => setSelectedTypeBankId(Number(event.target.value) || null)}
              className="h-10 min-h-10 max-w-full rounded-lg sm:w-44"
            >
              <option value="">全部题库</option>
              {banks.map((bank) => (
                <option key={bank.id} value={bank.id}>
                  {bank.name}
                </option>
              ))}
            </SelectInput>
          }
        >
          <div className="dashboard-distribution min-h-[15.5rem]">
            <div className="relative h-48 min-w-0" role="group" aria-label="题型分布环形图">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices}
                    innerRadius="62%"
                    outerRadius="88%"
                    dataKey="value"
                    stroke="var(--dash-panel)"
                    strokeWidth={2}
                    isAnimationActive={false}
                  >
                    {slices.map((slice) => (
                      <Cell key={slice.type} fill={slice.color} />
                    ))}
                  </Pie>
                  {chartData.length > 0 && <Tooltip content={<PieTooltip />} />}
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid content-center justify-items-center gap-0.5">
                <p className="dashboard-muted text-[0.8125rem]">
                  {selectedTypeBankId ? '题库题数' : '总题数'}
                </p>
                <p className="text-xl font-bold tabular-nums">{formatNumber(distributionTotal)}</p>
              </div>
            </div>
            <ul aria-label="题型数量和占比" className="dashboard-legend">
              {typeRows.map(({ type, name, value, color }) => (
                <li
                  key={type}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 py-2 text-sm"
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-sm"
                    style={{ backgroundColor: color }}
                  />
                  <span>{name}</span>
                  <span className="font-semibold tabular-nums">{formatNumber(value)}</span>
                  <span className="dashboard-muted w-12 text-right text-[0.8125rem] tabular-nums">
                    {distributionTotal > 0 ? ((value / distributionTotal) * 100).toFixed(1) : '0.0'}
                    %
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </ChartCard>
      </div>

      <SurfaceCard className="dashboard-recent" padding="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database size={18} className="dashboard-accent" aria-hidden="true" />
            <h2>最近操作</h2>
          </div>
          {operationLogs.length > 0 && (
            <span className="dashboard-muted text-sm">最新 {operationLogs.length} 条</span>
          )}
        </div>
        <TimelineLog
          logs={operationLogs as Parameters<typeof TimelineLog>[0]['logs']}
          formatTime={formatOperationTime}
        />
      </SurfaceCard>
    </div>
  );
};

export default Dashboard;
