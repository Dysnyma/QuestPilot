import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';
import type { AnswerMetrics, PracticeAnalytics } from '../../src/api/types';

const date = '2026-11-20T12:00:00Z';
const bank = {
  id: 2,
  name: '作业二',
  subject: '数据科学导论',
  chapter: '数据预处理',
  description: null,
  createdAt: date,
  updatedAt: date,
};
const answers: AnswerMetrics = {
  seen: 6,
  answered: 5,
  graded: 6,
  correct: 3,
  incorrect: 2,
  unanswered: 1,
  flagged: 1,
  pendingSelf: 0,
  selfGraded: 0,
  partialSelf: 0,
  missingReference: 0,
  earnedPoints: 3,
  gradedPoints: 6,
};
const activity = {
  completed: 2,
  timedOut: 1,
  abandoned: 0,
  durationMs: 90000,
  averageMs: 45000,
  medianMs: 45000,
  shortestMs: 30000,
  longestMs: 60000,
};
const stats: PracticeAnalytics = {
  activity,
  answers,
  uniqueQuestions: 3,
  days: [{ day: '2026-11-20', activity, answers }],
  byType: [{ key: 'boolean', label: 'boolean', completed: 2, answers }],
  byBank: [{ key: '2', label: bank.name, completed: 2, answers }],
  byMode: [{ key: 'exam', label: 'exam', completed: 2, answers }],
  bySubject: [{ key: 'subject', label: bank.subject, completed: 2, answers }],
  byChapter: [{ key: 'chapter', label: bank.chapter, completed: 2, answers }],
  questions: [
    {
      questionId: 13,
      bankId: 2,
      questionType: 'boolean',
      content: '预处理题目',
      available: true,
      answers: { ...answers, seen: 2, answered: 2, correct: 0, graded: 2, unanswered: 0 },
      lastAt: date,
      lastResult: 'incorrect',
      recovered: 0,
    },
  ],
  recent: [
    {
      sessionId: 41,
      finishedAt: date,
      mode: 'exam',
      status: 'timed_out',
      durationMs: 60000,
      banks: [2],
      answers,
    },
  ],
};

test('opens a whole attempt from a scoped recent row and keeps paper order and snapshots', async ({
  page,
}) => {
  const second = { ...bank, id: 4, name: '作业四' };
  const questions = [
    {
      bankId: second.id,
      questionId: 15,
      position: 1,
      snapshot: {
        type: 'boolean',
        content: '整场第一题',
        answer: '正确',
        analysis: '当时保存的解析',
      },
      answer: '错误',
      outcome: 'incorrect',
      isCorrect: false,
      firstAnswerAt: date,
      lastAnswerAt: date,
    },
    {
      bankId: bank.id,
      questionId: 13,
      position: 2,
      snapshot: { type: 'boolean', content: '整场第二题', answer: '正确' },
      answer: '正确',
      outcome: 'correct',
      isCorrect: true,
      firstAnswerAt: date,
      lastAnswerAt: date,
    },
  ];
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank, second],
    stats_get_practice_analytics: stats,
    practice_get_attempt_review: {
      ...stats.recent[0],
      attemptKey: 'mixed-exam',
      startedAt: date,
      questions,
    },
  });
  await page.goto('/#/practice-stats?bankId=2&period=all');
  await expect(page.getByRole('link', { name: '作业二', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '查看整场' }).click();
  await expect(page.getByRole('heading', { name: '整场回看' })).toBeVisible();
  await expect(page.getByText('2 / 2 题 · 2 个题库')).toBeVisible();
  const rows = page.locator('details > summary');
  await expect(rows.nth(0)).toContainText(/第 1 题.*作业四.*整场第一题/);
  await expect(rows.nth(1)).toContainText(/第 2 题.*作业二.*整场第二题/);
  await page.getByRole('combobox', { name: '答题结果' }).selectOption('incorrect');
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await expect(page.getByText('当时的作答')).toBeVisible();
  await expect(page.getByText('当时的参考答案')).toBeVisible();
  await expect(page.getByText('当时保存的解析')).toBeVisible();
  expect(await readTauriInvocations(page, 'practice_get_attempt_review')).toEqual([
    expect.objectContaining({ args: { sessionId: 41 } }),
  ]);
  await page.getByRole('link', { name: '返回学习统计' }).click();
  await expect(page).toHaveURL(/practice-stats\?bankId=2&period=all$/);
});

test('Markdown export previews full and compact reports and saves the selected snapshot', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    stats_get_practice_analytics: stats,
    stats_preview_learning_report: { previewId: 11, questions: 59, sessions: 12, bytes: 24576 },
    stats_export_learning_report: { questions: 40, sessions: 2, bytes: 8192 },
  });
  await page.goto('/#/practice-stats');
  const exportReport = page.getByRole('button', { name: '导出 Markdown' });
  await expect(exportReport).toBeDisabled();
  await page
    .getByRole('combobox', { name: '科目', exact: true })
    .selectOption({ label: bank.subject });
  await page.getByRole('combobox', { name: '时间范围', exact: true }).selectOption('7');
  await page.getByRole('combobox', { name: '章节', exact: true }).selectOption(bank.chapter);
  await page.evaluate(() => {
    const bridge = (
      window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    bridge.invoke = async (command, args) => {
      const result = await original(command, args);
      return command === 'stats_preview_learning_report' && args?.kind === 'compact'
        ? { previewId: 12, questions: 40, sessions: 2, bytes: 8192 }
        : result;
    };
  });
  await exportReport.click();
  const dialog = page.getByRole('dialog', { name: '预览学习报告' });
  await expect(dialog.getByText('24.0 KiB')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: '完整报告' })).toBeChecked();
  await dialog.getByRole('radio', { name: 'AI 精简报告' }).check();
  await expect(dialog.getByText('8.0 KiB')).toBeVisible();
  await expect(dialog.getByText('40 道', { exact: true })).toBeVisible();
  await expect(dialog.getByText('2 场', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '保存 Markdown' }).click();
  await expect(page.getByText('已导出学习报告（40 道题，2 场答题记录）')).toBeVisible();
  expect(
    (await readTauriInvocations(page, 'stats_preview_learning_report')).map(({ args }) => args),
  ).toEqual([
    { subject: bank.subject, kind: 'full' },
    { subject: bank.subject, kind: 'compact' },
  ]);
  expect((await readTauriInvocations(page, 'stats_export_learning_report'))[0].args).toEqual({
    previewId: 12,
  });
});

test('detailed statistics expose all dimensions, question counts and a focused retry', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    stats_get_practice_analytics: stats,
    question_get_by_id: {
      id: 13,
      bankId: 2,
      type: 'boolean',
      content: '预处理题目',
      answer: '正确',
      options: null,
      analysis: null,
    },
  });
  await page.goto('/#/dashboard');
  await page.getByRole('link', { name: '学习统计', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '学习统计' })).toBeVisible();
  await expect(page.getByText('答对 3 / 可判 6 题次')).toBeVisible();
  await expect(page.getByRole('heading', { name: '每日正确率与作答率' })).toBeVisible();
  await page.getByRole('combobox', { name: '时间范围', exact: true }).selectOption('all');
  await page
    .getByRole('combobox', { name: '科目', exact: true })
    .selectOption({ label: bank.subject });
  await page.getByRole('combobox', { name: '章节', exact: true }).selectOption(bank.chapter);
  await page.getByRole('combobox', { name: '题库', exact: true }).selectOption('2');
  await page.getByRole('combobox', { name: '模式', exact: true }).selectOption('exam');
  await expect
    .poll(
      async () =>
        (await readTauriInvocations(page, 'stats_get_practice_analytics')).slice(-1)[0]?.args,
    )
    .toEqual({
      filter: { subject: bank.subject, chapter: bank.chapter, bankId: 2, mode: 'exam' },
    });
  await page.getByRole('combobox', { name: '分类维度', exact: true }).selectOption('byMode');
  await expect(page.getByRole('rowheader', { name: '模拟机考' })).toBeVisible();
  await page.getByRole('combobox', { name: '分类维度', exact: true }).selectOption('byBank');
  await expect(page.getByRole('rowheader', { name: '作业二' }).getByRole('link')).toHaveAttribute(
    'href',
    '#/practice-history/2',
  );
  await page.getByRole('button', { name: '反复答错 1' }).click();
  const questions = page.getByRole('table', { name: '逐题统计' });
  await expect(questions.getByRole('columnheader', { name: '反复答错' })).toBeVisible();
  const question = questions.getByRole('button', { name: /预处理题目/ });
  await question.click();
  await expect(question).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: '再练这题' })).toBeVisible();
  await page.getByRole('link', { name: '专项练习（1 题）' }).click();
  await expect(page.getByRole('heading', { name: '复习卷' })).toBeVisible();
  await expect(page.getByRole('article', { name: '第 1 题' })).toContainText('预处理题目');
});

test('statistics carry the selected subject to practice and confirm explicit clear scopes', async ({
  page,
}) => {
  const other = { ...bank, id: 3, name: '线性代数题库', subject: '线性代数', chapter: '矩阵' };
  const uncategorized = { ...bank, id: 4, name: '旧题库', subject: null, chapter: null };
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank, other, uncategorized],
    question_bank_get_subjects: [bank.subject, other.subject, '暂未添加题库的科目'],
    stats_get_practice_analytics: stats,
  });
  await page.goto('/#/practice-stats');
  await page.evaluate(
    (emptyStats) => {
      const api = (
        window as unknown as {
          __TAURI_INTERNALS__: {
            invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      const original = api.invoke;
      const cleared = new Set<string>();
      api.invoke = async (cmd, args = {}) => {
        const response = await original(cmd, args);
        if (cmd === 'practice_clear_learning_history') {
          const scope = args.scope as { kind: string; name?: string };
          cleared.add(scope.kind === 'subject' ? scope.name! : scope.kind);
        }
        const subject = (args.filter as { subject?: string } | undefined)?.subject;
        if (
          cmd === 'stats_get_practice_analytics' &&
          (cleared.has('all') || cleared.has(subject ?? ''))
        ) {
          return emptyStats;
        }
        return response;
      };
    },
    { ...stats, recent: [], questions: [] },
  );

  const subject = page.getByRole('combobox', { name: '科目', exact: true });
  await expect(subject.locator('option', { hasText: '暂未添加题库的科目' })).toHaveCount(1);
  await subject.selectOption({ label: '未归类的题库' });
  await expect
    .poll(
      async () =>
        (await readTauriInvocations(page, 'stats_get_practice_analytics')).at(-1)?.args.filter,
    )
    .toMatchObject({ subject: '' });
  await subject.selectOption({ label: bank.subject });
  await page.getByRole('link', { name: '开始练习', exact: true }).click();
  await expect(page.getByRole('heading', { name: bank.name, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: other.name, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '模拟机考', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: bank.name, exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: other.name, exact: true })).toHaveCount(0);
  await page.goBack();

  const open = page.getByRole('button', { name: '清除答题数据', exact: true });
  await open.click();
  const dialog = page.getByRole('alertdialog', { name: '清除答题数据' });
  const scope = dialog.getByRole('combobox', { name: '清除范围' });
  await expect(scope.locator('option:checked')).toHaveText(bank.subject);
  await expect(dialog).toContainText('所有时间');
  await dialog.getByRole('button', { name: '取消' }).click();
  expect(await readTauriInvocations(page, 'practice_clear_learning_history')).toHaveLength(0);

  await open.click();
  await dialog.getByRole('button', { name: '清除所选科目答题数据' }).click();
  await expect(page.getByText('已清除「数据科学导论」的答题数据')).toBeVisible();
  await expect(page.getByRole('heading', { name: '所选范围暂无答题明细' })).toBeVisible();
  await subject.selectOption({ label: other.subject });
  await expect(page.getByRole('heading', { name: '最近场次' })).toBeVisible();
  await open.click();
  await scope.selectOption({ label: '全部科目' });
  await dialog.getByRole('button', { name: '清除全部答题数据' }).click();
  await expect(page.getByText('已清除全部答题数据')).toBeVisible();
  await expect(page.getByRole('heading', { name: '所选范围暂无答题明细' })).toBeVisible();
  expect(
    (await readTauriInvocations(page, 'practice_clear_learning_history')).map(({ args }) => args),
  ).toEqual([{ scope: { kind: 'subject', name: bank.subject } }, { scope: { kind: 'all' } }]);
});

test.describe('learning statistics at 175% device scaling', () => {
  test.use({ deviceScaleFactor: 1.75, viewport: { width: 1463, height: 867 } });

  for (const theme of ['light', 'dark'] as const) {
    test('charts, legends and the question table fit in ' + theme, async ({ page }, testInfo) => {
      await injectTauriSmokeHarness(page, {
        settings_get_theme: theme,
        question_bank_get_all: [bank],
        stats_get_practice_analytics: {
          ...stats,
          days: [
            {
              day: '2026-11-19',
              activity: { ...activity, completed: 1 },
              answers: { ...answers, correct: 2 },
            },
            ...stats.days,
            {
              day: '2026-11-21',
              activity: { ...activity, completed: 3 },
              answers: { ...answers, correct: 4, answered: 6 },
            },
          ],
          questions: [
            ...stats.questions,
            {
              ...stats.questions[0],
              questionId: 14,
              content: '如何判断数据预处理中的缺失值是否随机出现，并决定用哪一种方式填补？',
              lastResult: 'partial',
              answers: { ...answers, partialSelf: 1 },
            },
          ],
        },
      });
      await page.goto('/#/practice-stats');
      expect(await page.evaluate(() => devicePixelRatio)).toBe(1.75);
      const rateChart = page.getByRole('group', { name: '答题趋势图' });
      const timeChart = page.getByRole('group', { name: '用时与场次图' });
      const legend = page.getByRole('list', { name: '答题趋势图例' });
      await expect(rateChart.locator('.recharts-line-curve')).toHaveCount(2);
      await expect(rateChart.getByText('100%', { exact: true })).toBeVisible();
      await expect(legend.locator('[data-dashed]')).toHaveCSS('border-top-style', 'dashed');
      await expect(timeChart.locator('.recharts-bar')).toBeVisible();
      await expect(timeChart.locator('.recharts-line-curve')).toBeVisible();
      await expect(page.getByRole('list', { name: '用时与场次图例' })).toContainText('右轴');
      expect((await rateChart.boundingBox())!.y).toBeCloseTo((await timeChart.boundingBox())!.y, 0);
      await page.screenshot({
        path: testInfo.outputPath('analytics-trends-175.png'),
        animations: 'disabled',
      });

      const table = page.getByRole('table', { name: '逐题统计' });
      await expect(table.getByRole('columnheader')).toHaveCount(5);
      await expect(table.getByText('自评失分', { exact: true })).toBeVisible();
      await expect(table.getByRole('columnheader', { name: '客观正确率' })).toHaveCSS(
        'text-align',
        'right',
      );
      const toggle = table.getByRole('button', { name: /预处理题目/ });
      await toggle.focus();
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(table.getByRole('link', { name: '再练这题' })).toBeVisible();
      await page.getByRole('heading', { name: '逐题表现' }).scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath('analytics-questions-175.png'),
        animations: 'disabled',
      });

      await page.setViewportSize({ width: 900, height: 760 });
      await expect
        .poll(() =>
          page.locator('.analytics-page').evaluate((node) => node.scrollWidth - node.clientWidth),
        )
        .toBeLessThanOrEqual(1);
    });
  }
});
