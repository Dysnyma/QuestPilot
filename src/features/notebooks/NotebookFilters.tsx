import type { ReactNode } from 'react';
import { ChevronDown, RotateCcw, Search, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  SelectInput,
  TextInput,
} from '../../components/ui';
import { TYPE_LABELS } from '../../lib/questionLabels';
import { cn } from '../../lib/utils';
import { PRACTICE_QUESTION_TYPES } from '../practice/practiceDraft';
import type { Notebook } from './filters';

function toggle<T>(selected: T[], value: T) {
  return selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value];
}

const pill = (selected: boolean) =>
  cn(
    'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold',
    selected
      ? 'bg-primary text-white'
      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700',
  );

export default function NotebookFilters({
  list,
  children,
}: {
  list: Notebook;
  children?: ReactNode;
}) {
  const { book, filters, change, reset, subjects, banks, typeCounts, selectSubject } = list;
  const { subject, bankIds, types, search, repeat, sort } = filters;
  const marked = book === 'marked';
  const title = marked ? '标记' : '答错';
  const availableTypes = PRACTICE_QUESTION_TYPES.filter(
    (type) => typeCounts.has(type) || types.includes(type),
  );
  const bankLabel = (id: number) => banks.find((b) => b.id === id)?.label ?? '已无匹配题目';
  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={marked ? '标记科目' : '错题科目'}
      >
        <button
          className={pill(subject === null)}
          aria-pressed={subject === null}
          onClick={() => selectSubject(null)}
        >
          全部科目 <span className="text-xs">{list.total}</span>
        </button>
        {subjects.map(([name, total]) => (
          <button
            key={name}
            className={pill(subject === name)}
            aria-pressed={subject === name}
            onClick={() => selectSubject(name)}
          >
            <span className="break-all">{name || '未归类'}</span>{' '}
            <span className="text-xs tabular-nums">{total}</span>
          </button>
        ))}
        {subject !== null && !subjects.some(([name]) => name === subject) && (
          <span className="text-sm">{subject || '未归类'} · 0 题</span>
        )}
        <button
          className="ml-auto inline-flex items-center gap-1 px-2 py-2 text-sm font-semibold text-primary hover:underline"
          onClick={reset}
        >
          <RotateCcw size={15} />
          重置筛选
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="筛选题库"
            className="ui-control inline-flex w-full items-center justify-between gap-2 px-3 text-sm sm:w-52"
          >
            <span className="truncate">
              {bankIds.length ? '已选 ' + bankIds.length + ' 个题库' : '全部题库'}
            </span>
            <ChevronDown size={16} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] max-w-[85vw] overflow-y-auto"
          >
            <DropdownMenuCheckboxItem
              checked={!bankIds.length}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => change({ bankIds: [] })}
            >
              全部题库
            </DropdownMenuCheckboxItem>
            {banks.map((bank) => (
              <DropdownMenuCheckboxItem
                key={bank.id}
                checked={bankIds.includes(bank.id)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={() => change({ bankIds: toggle(bankIds, bank.id) })}
              >
                {bank.label} <span className="ml-auto text-xs text-slate-500">{bank.count}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <label className="relative min-w-0 flex-1 basis-56">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <TextInput
            type="search"
            className="pl-9"
            aria-label={marked ? '搜索标记题目' : '搜索错题'}
            placeholder="搜索题干、题库、题型或 #ID"
            value={search}
            onChange={(e) => change({ search: e.target.value })}
          />
        </label>
        <div className="w-40">
          <SelectInput
            aria-label="排序方式"
            value={sort}
            onChange={(e) => change({ sort: e.target.value === 'recent' ? 'recent' : 'count' })}
          >
            <option value="count">{title}次数最多</option>
            <option value="recent">{marked ? '最近标记交卷' : '最近答错'}</option>
          </SelectInput>
        </div>
      </div>
      {!!bankIds.length && (
        <div className="flex flex-wrap gap-2">
          {bankIds.map((id) => (
            <button
              key={id}
              className="inline-flex items-center gap-1 rounded-md bg-primary-soft px-2 py-1 text-xs font-semibold text-primary"
              aria-label={'取消筛选 ' + bankLabel(id)}
              onClick={() => change({ bankIds: toggle(bankIds, id) })}
            >
              {bankLabel(id)} <X size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="筛选题型">
        <button
          className={pill(!types.length)}
          aria-pressed={!types.length}
          onClick={() => change({ types: [] })}
        >
          全部题型
        </button>
        {availableTypes.map((type) => (
          <button
            key={type}
            className={pill(types.includes(type))}
            aria-pressed={types.includes(type)}
            onClick={() => change({ types: toggle(types, type) })}
          >
            {TYPE_LABELS[type]}{' '}
            <span className="text-xs tabular-nums">{typeCounts.get(type) ?? 0}</span>
          </button>
        ))}
        <label
          className="ml-auto flex cursor-pointer items-center gap-2 py-1.5 text-sm font-medium"
          title={title + ' 2 次及以上'}
        >
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={repeat}
            onChange={(e) => change({ repeat: e.target.checked })}
          />
          只看反复{title}（{list.repeated}）
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-700">
        <span role="status" className="text-sm text-slate-600 dark:text-slate-300">
          筛选结果 <strong className="text-base text-primary">{list.results.length}</strong> 题
        </span>
        {children}
      </div>
      {!list.results.length && (
        <div className="rounded-lg bg-slate-50 p-5 text-center text-sm dark:bg-slate-800">
          没有符合条件的题目。
          <button className="font-semibold text-primary hover:underline" onClick={reset}>
            查看全部
          </button>
        </div>
      )}
    </div>
  );
}
