import type {
  AnalyticsFilter,
  AnswerMetrics,
  PracticeAttemptMode,
  PracticeAttemptStatus,
} from '../../api/types';

export const MODE_LABELS: Record<PracticeAttemptMode, string> = {
  ordered: '顺序练习',
  random: '随机练习',
  wrong: '错题重练',
  exam: '模拟机考',
  review: '复习卷',
};

export const STATUS_LABELS: Record<PracticeAttemptStatus, string> = {
  submitted: '已提交',
  timed_out: '到时交卷',
  abandoned: '主动退出',
};

export const percent = (value: number, total: number) =>
  total ? Math.round((value * 1000) / total) / 10 : null;
export const rate = (value: number, total: number) => {
  const result = percent(value, total);
  return result === null ? '—' : result + '%';
};

export const accuracy = (answers: AnswerMetrics) => rate(answers.correct, answers.graded);

export function duration(value: number | null) {
  if (value === null) return '—';
  if (!value) return '0 秒';
  if (value < 1000) return '<1 秒';
  const total = Math.floor(value / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return [
    hours ? hours + ' 小时' : '',
    minutes ? minutes + ' 分' : '',
    seconds ? seconds + ' 秒' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const localInputDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00');
  return Number.isNaN(date.getTime()) ? null : date;
};

export function analyticsPeriod(
  period: string,
  start: string,
  end: string,
): Pick<AnalyticsFilter, 'since' | 'until'> | null {
  if (period === 'all') return {};
  if (period === 'custom') {
    const since = localInputDate(start);
    const until = localInputDate(end);
    if (!since || !until || since > until) return null;
    until.setDate(until.getDate() + 1);
    return { since: since.toISOString(), until: until.toISOString() };
  }
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() + 1 - Number(period));
  const until = new Date();
  until.setHours(0, 0, 0, 0);
  until.setDate(until.getDate() + 1);
  return { since: since.toISOString(), until: until.toISOString() };
}

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
export const localTime = (value: string) => dateFormatter.format(new Date(value));

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
export const formatAttemptTime = (value: string | null) =>
  value ? dateFormat.format(new Date(value)) : '—';
