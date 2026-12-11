import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getExamTemplates, saveExamTemplates } from '../../../api';
import type { ExamTemplate, QuestionBank, QuestionType } from '../../../api/types';
import {
  ActionButton,
  AlertBanner,
  SelectInput,
  SurfaceCard,
  TextInput,
} from '../../../components/ui';
import { groupPracticeBanks } from '../bankGroups';
import { TYPE_LABELS } from '../../../lib/questionLabels';
import type { ExamConfig } from '../hooks/usePractice';

const labels = { ...TYPE_LABELS, short: '简答／计算题' };
const kinds = Object.keys(labels) as QuestionType[];
type Rule = { count: string; points: string };

export default function ExamSetup({
  banks,
  scoped,
  loading,
  onStartExam,
}: {
  banks: QuestionBank[];
  scoped: boolean;
  loading: boolean;
  onStartExam: (config: ExamConfig) => void;
}) {
  const [examBanks, setExamBanks] = useState<number[]>([]);
  const [minutes, setMinutes] = useState('60');
  const [count, setCount] = useState('');
  const validMinutes =
    Number.isInteger(Number(minutes)) && Number(minutes) >= 1 && Number(minutes) <= 300;
  const validCount = !count || (Number.isInteger(Number(count)) && Number(count) >= 1);

  const [useQuotas, setUseQuotas] = useState(false);
  const [rules, setRules] = useState<Partial<Record<QuestionType, Rule>>>({});
  const [name, setName] = useState('');
  const [activeTemplate, setActiveTemplate] = useState('');
  const client = useQueryClient();
  const templateQuery = useQuery({ queryKey: ['exam-templates'], queryFn: getExamTemplates });
  const templates = templateQuery.data ?? [];
  const visibleTemplates = scoped
    ? templates.filter((template) =>
        template.bankIds.every((id) => banks.some((bank) => bank.id === id)),
      )
    : templates;
  const mutation = useMutation({
    mutationFn: saveExamTemplates,
    onSuccess: (_, data) => client.setQueryData(['exam-templates'], data),
  });
  const updateRule = (kind: QuestionType, field: keyof Rule, value: string) => {
    setRules((previous) => ({
      ...previous,
      [kind]: { ...(previous[kind] ?? { count: '', points: '1' }), [field]: value },
    }));
  };
  const loadTemplate = (templateName: string) => {
    setActiveTemplate(templateName);
    const template: ExamTemplate | undefined = templates.find((row) => row.name === templateName);
    if (!template) return;
    setName(template.name);
    setExamBanks(template.bankIds);
    setMinutes(String(template.minutes));
    setUseQuotas(true);
    setRules(
      Object.fromEntries(
        template.quotas.map((rule) => [
          rule.kind,
          { count: String(rule.count), points: String(rule.points) },
        ]),
      ),
    );
  };
  const quotas = kinds.flatMap((kind) => {
    const rule = rules[kind];
    const count = Number(rule?.count ?? 0);
    return count ? [{ kind, count, points: Number(rule?.points) }] : [];
  });
  const selectedBanks = examBanks.filter((id) => banks.some((bank) => bank.id === id));
  const validQuotas =
    quotas.length > 0 &&
    quotas.every(
      (row) =>
        Number.isSafeInteger(row.count) &&
        row.count >= 1 &&
        row.count <= 1000 &&
        row.points >= 0.01 &&
        row.points <= 1000,
    );
  const valid = selectedBanks.length > 0 && validMinutes && (useQuotas ? validQuotas : validCount);
  const config = {
    bankIds: selectedBanks,
    minutes: Number(minutes),
    count: !useQuotas && count ? Number(count) : undefined,
    quotas: useQuotas ? quotas : undefined,
  };

  return (
    <SurfaceCard padding="p-5">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onStartExam(config);
        }}
      >
        {templateQuery.isError && <AlertBanner type="danger">读取模板失败。</AlertBanner>}
        {visibleTemplates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <SelectInput
              aria-label="已保存的模拟卷模板"
              value={activeTemplate}
              onChange={(event) => loadTemplate(event.target.value)}
            >
              <option value="">选择已保存的模板</option>
              {visibleTemplates.map((row) => (
                <option key={row.name}>{row.name}</option>
              ))}
            </SelectInput>
            <ActionButton
              type="button"
              variant="secondary"
              disabled={!activeTemplate || mutation.isPending}
              onClick={() => {
                mutation.mutate(templates.filter((row) => row.name !== activeTemplate));
                setActiveTemplate('');
              }}
            >
              删除模板
            </ActionButton>
          </div>
        )}
        <fieldset className="space-y-3">
          <legend className="mb-2 font-semibold">选择题库</legend>
          {groupPracticeBanks(banks, 'subject').map(([name, group]) => (
            <div
              key={name}
              role="group"
              aria-label={name || '未分类'}
              className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
            >
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {name || '未分类'}
              </h3>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {group.map((bank) => (
                  <label key={bank.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedBanks.includes(bank.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setExamBanks((ids) =>
                          checked ? [...ids, bank.id] : ids.filter((id) => id !== bank.id),
                        );
                      }}
                    />
                    {bank.name}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
        <div className="grid max-w-lg gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span>时长（分钟）</span>
            <TextInput
              type="number"
              min={1}
              max={300}
              required
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
          <label className="space-y-1 text-sm">
            <span>抽题数（留空做全卷）</span>
            <TextInput
              type="number"
              min={1}
              value={count}
              disabled={useQuotas}
              onChange={(event) => setCount(event.target.value)}
            />
          </label>
        </div>
        {useQuotas && (
          <fieldset className="grid max-w-lg gap-2">
            <legend className="mb-2 text-sm font-semibold">每种题型的题量和单题分值</legend>
            {kinds.map((kind) => (
              <div
                key={kind}
                className="grid grid-cols-[minmax(8rem,1fr)_1fr_1fr] items-center gap-2 text-sm"
              >
                <span>{labels[kind]}</span>
                <TextInput
                  aria-label={labels[kind] + '题量'}
                  type="number"
                  min={0}
                  max={1000}
                  placeholder="题量"
                  value={rules[kind]?.count ?? ''}
                  onChange={(event) => updateRule(kind, 'count', event.target.value)}
                />
                <TextInput
                  aria-label={labels[kind] + '分值'}
                  type="number"
                  min={0.01}
                  max={1000}
                  step="any"
                  value={rules[kind]?.points ?? '1'}
                  onChange={(event) => updateRule(kind, 'points', event.target.value)}
                />
              </div>
            ))}
            <p className="text-sm text-slate-500">
              共 {quotas.reduce((sum, quota) => sum + quota.count, 0)} 题，
              {quotas.reduce((sum, quota) => sum + quota.points * quota.count, 0)} 分
            </p>
          </fieldset>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={useQuotas}
            onChange={(event) => setUseQuotas(event.target.checked)}
          />
          按题型设置题量和分值
        </label>
        {useQuotas && (
          <div className="flex flex-wrap items-center gap-2">
            <TextInput
              aria-label="模板名称"
              placeholder="模板名称，例如期末模拟"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
            />
            <ActionButton
              type="button"
              variant="secondary"
              disabled={
                !valid ||
                !name.trim() ||
                templateQuery.isPending ||
                templateQuery.isError ||
                mutation.isPending
              }
              onClick={() => {
                const template = {
                  name: name.trim(),
                  bankIds: selectedBanks,
                  minutes: Number(minutes),
                  quotas,
                };
                mutation.mutate([
                  ...templates.filter((row) => row.name !== template.name),
                  template,
                ]);
              }}
            >
              保存模板
            </ActionButton>
          </div>
        )}
        {mutation.isSuccess && (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
            模板列表已保存。
          </p>
        )}
        {mutation.isError && (
          <AlertBanner type="danger">
            {mutation.error instanceof Error ? mutation.error.message : String(mutation.error)}
          </AlertBanner>
        )}
        <ActionButton type="submit" disabled={loading || !valid}>
          开始机考
        </ActionButton>
      </form>
    </SurfaceCard>
  );
}
