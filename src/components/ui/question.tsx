import React, { type ButtonHTMLAttributes, type ElementType, type ReactNode } from 'react';
import { ArrowRight, Edit3, Trash2 } from 'lucide-react';
import { getPublicAssetPath } from '../../lib/assets';
import { cn } from '../../lib/utils';
import { ActionButton, IconButton, SurfaceCard, StatusBadge } from './base';

const typeVariants: Record<
  string,
  'primary' | 'success' | 'warning' | 'danger' | 'muted' | 'purple' | 'orange'
> = {
  single: 'primary',
  multiple: 'success',
  boolean: 'orange',
  fill: 'purple',
  short: 'muted',
  coding: 'muted',
};

const QB_ICONS = [
  '/questionbank-icons/QBicon1.webp',
  '/questionbank-icons/QBicon2.webp',
  '/questionbank-icons/QBicon3.webp',
  '/questionbank-icons/QBicon4.webp',
  '/questionbank-icons/QBicon5.webp',
  '/questionbank-icons/QBicon6.webp',
  '/questionbank-icons/QBicon7.webp',
];

const getRandomIcon = (bankId: number | undefined) => {
  const seed = bankId ? bankId * 9301 + 49297 : Date.now();
  const index = seed % QB_ICONS.length;
  return getPublicAssetPath(QB_ICONS[index]);
};

export function QuestionBankCard({
  bank,
  onClick,
  onEdit,
  onDelete,
  formatDate,
}: {
  bank: {
    id: number;
    name: string;
    description?: string | null;
    createdAt: string;
    questionCount?: number;
    question_count?: number;
  };
  onClick: () => void;
  onEdit?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
  onDelete?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
  formatDate?: (v: string) => string;
}) {
  const iconSrc = getRandomIcon(bank.id);

  return (
    <SurfaceCard
      as="article"
      padding="px-3 py-2.5 sm:px-4"
      className="relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl shadow-none transition-colors hover:border-blue-300 dark:hover:border-blue-500/60"
    >
      <img src={iconSrc} alt="" className="size-10 rounded-md object-contain" />
      <div className="min-w-0">
        <div className="text-sm font-semibold leading-5 text-slate-900 dark:text-white">
          <button
            type="button"
            className="block text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
            onClick={onClick}
          >
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{bank.name}</span>
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
          <span className="font-medium tabular-nums text-primary">
            {bank.questionCount ?? bank.question_count ?? 0} 道题目
          </span>
          <span className="text-slate-500 dark:text-slate-300">
            {formatDate ? formatDate(bank.createdAt) : bank.createdAt}
          </span>
        </div>
        {bank.description && (
          <p className="mt-0.5 line-clamp-1 text-xs text-slate-600 dark:text-slate-300">
            {bank.description}
          </p>
        )}
      </div>
      <div className="relative z-10 flex shrink-0 items-center">
        <IconButton label="编辑题库" icon={Edit3} onClick={onEdit} />
        <IconButton
          label="删除题库"
          icon={Trash2}
          onClick={onDelete}
          className="hover:bg-red-50 hover:text-danger dark:hover:bg-red-900/20"
        />
      </div>
    </SurfaceCard>
  );
}

export function PracticeCard({
  bank,
  icon: _Icon,
  index: _index = 0,
  selected = false,
  onSelect,
  onStart,
  actionLabel = '开始练习',
  progress,
  draftDetails,
  onDiscard,
  disabled,
}: {
  bank: {
    id: number;
    name: string;
    chapter?: string | null;
    questionCount?: number;
    question_count?: number;
  };
  icon?: ElementType;
  index?: number;
  selected?: boolean;
  onSelect?: () => void;
  onStart?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
  actionLabel?: string;
  progress?: string;
  draftDetails?: ReactNode;
  onDiscard?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
  disabled?: boolean;
}) {
  const iconSrc = getRandomIcon(bank.id);

  return (
    <SurfaceCard
      hover
      as="article"
      className={cn(
        'group flex h-full cursor-pointer flex-col overflow-hidden hover:shadow-none [&:hover]:border-transparent',
        selected && 'ring-2 ring-primary/30',
      )}
      padding="p-0"
      onClick={onSelect}
    >
      <div className="flex grow items-center gap-4">
        <div className="size-[72px] shrink-0">
          <img src={iconSrc} alt="" className="h-full w-full object-cover" />
        </div>
        <div className="min-w-0 flex-1 py-4 pr-4">
          <h3 className="line-clamp-2 text-sm font-extrabold text-gray-900 dark:text-white">
            {bank.name}
          </h3>
          <p className="mt-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
            {progress ?? (bank.questionCount || 0) + ' 道题目'}
          </p>
          {draftDetails && <div className="mt-1">{draftDetails}</div>}
          {bank.chapter && bank.chapter !== bank.name && (
            <p
              className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300"
              title={bank.chapter}
            >
              {bank.chapter}
            </p>
          )}
        </div>
        {onDiscard && (
          <div className="mr-2 self-start pt-2">
            <IconButton
              label="删除暂存"
              title="删除暂存"
              icon={Trash2}
              tooltip={false}
              disabled={disabled}
              onClick={onDiscard}
              className="size-8 text-slate-600 hover:text-red-700 dark:text-slate-300 dark:hover:text-red-300"
            />
          </div>
        )}
      </div>
      <div className="mx-5 mb-5 mt-3 flex items-center gap-3 rounded-2xl bg-blue-50 p-2 dark:bg-gray-700">
        <button
          type="button"
          onClick={onStart}
          disabled={disabled}
          className="flex-1 rounded-xl px-4 py-2.5 text-left text-sm font-bold text-primary transition-colors hover:bg-white dark:hover:bg-gray-800"
        >
          {actionLabel}
        </button>
        <span className="inline-flex size-10 items-center justify-center rounded-full bg-white text-primary shadow-sm dark:bg-gray-800">
          <ArrowRight size={18} />
        </span>
      </div>
    </SurfaceCard>
  );
}

export function QuestionCard({
  children,
  selected = false,
  className,
}: {
  children?: ReactNode;
  selected?: boolean;
  className?: string;
}) {
  return (
    <SurfaceCard className={cn(selected && 'ring-2 ring-primary/25', className)} padding="p-6">
      {children}
    </SurfaceCard>
  );
}

export function QuizShell({
  current,
  total,
  children,
  actions,
  className,
}: {
  current: number;
  total: number;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const progress = total > 0 ? Math.round((current / total) * 100) : 0;
  return (
    <div className={cn('mx-auto max-w-3xl space-y-5', className)}>
      <div>
        <div className="mb-2 flex justify-between text-sm font-semibold text-gray-500">
          <span>
            第 {current} 题 / 共 {total} 题
          </span>
          <span>{progress}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-blue-100">
          <div
            className="h-full rounded-full bg-primary transition-all duration-200"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
      <SurfaceCard padding="p-7">
        {children}
        {actions && (
          <div className="mt-6 flex justify-end gap-3 border-t border-gray-100 pt-5 dark:border-gray-700">
            {actions}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}

export function AnswerOptionCard({
  children,
  state = 'default',
  onClick,
  disabled,
}: {
  children?: ReactNode;
  state?: 'default' | 'selected' | 'correct' | 'wrong';
  onClick?: () => void;
  disabled?: boolean;
}) {
  const stateClass = {
    default:
      'border-gray-200 bg-white hover:border-primary hover:bg-blue-50/60 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700',
    selected: 'border-primary bg-primary-soft text-primary',
    correct:
      'border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300',
    wrong:
      'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'w-full rounded-2xl border p-4 text-left transition-all active:scale-[0.99] disabled:cursor-default',
        stateClass[state] || stateClass.default,
      )}
    >
      {children}
    </button>
  );
}

export function ResultSummary({
  title,
  subtitle,
  stats,
  score,
  actions,
  icon: Icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  stats: Array<{ label: string; value: ReactNode; className?: string }>;
  score?: number | null;
  actions?: ReactNode;
  icon?: ElementType;
}) {
  return (
    <SurfaceCard className="mx-auto max-w-2xl text-center" padding="p-8">
      {Icon && (
        <div className="ui-icon-tile mx-auto mb-6 size-20 bg-primary-soft text-primary">
          <Icon size={38} />
        </div>
      )}
      <h2 className="text-2xl font-extrabold text-gray-900 dark:text-white">{title}</h2>
      {subtitle && <p className="mt-2 text-gray-500 dark:text-gray-400">{subtitle}</p>}
      <div className="my-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map((item) => (
          <div
            key={item.label}
            className={cn('rounded-2xl p-4', item.className || 'bg-gray-50 dark:bg-gray-700')}
          >
            <p className="text-3xl font-extrabold">{item.value}</p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{item.label}</p>
          </div>
        ))}
      </div>
      {score != null && (
        <div className="mb-8">
          <p className="text-6xl font-extrabold text-primary">{score}%</p>
          <p className="mt-2 text-gray-500">正确率</p>
        </div>
      )}
      {actions && <div className="flex flex-wrap justify-center gap-3">{actions}</div>}
    </SurfaceCard>
  );
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  className,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  if (!totalPages || totalPages <= 1) return null;
  return (
    <div className={cn('flex items-center justify-center gap-2', className)}>
      <ActionButton
        variant="secondary"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        上一页
      </ActionButton>
      <span className="px-3 text-sm font-semibold text-gray-500">
        {page} / {totalPages}
      </span>
      <ActionButton
        variant="secondary"
        size="sm"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        下一页
      </ActionButton>
    </div>
  );
}

export function TypeBadge({ type, label }: { type: string; label: ReactNode }) {
  return <StatusBadge variant={typeVariants[type] ?? 'muted'}>{label}</StatusBadge>;
}
