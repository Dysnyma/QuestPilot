import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-11-28T00:00:00Z';
const bank = {
  id: 1,
  name: '机考样卷',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const base = { bankId: 1, analysis: null, createdAt: timestamp, updatedAt: timestamp };
const questions = [
  {
    ...base,
    id: 2,
    type: 'coding',
    content: '写出 Python 代码。',
    options: null,
    answer: 'print(1)',
  },
  {
    ...base,
    id: 1,
    type: 'single',
    content: '选出质数。',
    options: [
      { id: 'A', text: '4' },
      { id: 'B', text: '5' },
    ],
    answer: 'B',
    analysis: '5 是质数。',
  },
];

test('timed practice restores a draft, submits on expiry and reviews handwritten code', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: 850 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_id: questions[1],
    question_get_by_bank_id: { data: questions, total: 2, page: 1, pageSize: 1000, totalPages: 1 },
  });
  await page.clock.install();
  await page.goto('/#/practice');
  await page.getByRole('button', { name: /^单题练习/ }).click();
  await page.getByRole('button', { name: '模拟机考', exact: true }).click();
  await expect(page.getByRole('group', { name: '答题方式' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: '机考样卷' }).check();
  await page.getByLabel('时长（分钟）').fill('1');
  await page.getByRole('button', { name: '开始机考' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('radio', { name: 'B 5' }).check();
  const navigator = page.getByRole('complementary', { name: '答题卡' });
  await expect(navigator.getByRole('button', { name: '跳到第 1 题，已答' })).toBeVisible();
  await expect(navigator.getByLabel('答题卡图例')).toHaveCount(0);
  await expect(page.getByText('5 是质数。')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'A 4' })).toBeEnabled();
  await page.getByRole('button', { name: '标记第 1 题待回看' }).click();
  await expect(page.getByRole('article', { name: '第 1 题', exact: true })).toBeVisible();
  await expect(page.getByRole('article', { name: '第 2 题', exact: true })).toBeVisible();
  const code = page.getByRole('textbox', { name: '代码和手推输出' });
  await code.fill('if True:\n    print(1)');
  await expect(page.getByText('参考答案', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '检查本题' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '离线自评' })).toHaveCount(0);
  await page.reload();
  await expect(code).toHaveValue('if True:\n    print(1)');
  await expect(page.getByRole('button', { name: /第 1 题.*已标记/ })).toBeVisible();
  await page.getByRole('button', { name: '交卷', exact: true }).click();
  const summary = page.getByRole('alertdialog', { name: '交卷前检查' });
  await expect(summary).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(summary).toBeHidden();
  await expect(page.getByText('已交卷', { exact: true })).toBeVisible();
  await expect(page.getByText('待评题数', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看整卷' }).click();
  await expect(navigator.getByRole('button', { name: '跳到第 1 题，正确，已标记' })).toBeVisible();
  await expect(navigator.getByRole('button', { name: '跳到第 2 题，已答' })).toBeVisible();
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible();
  await expect(page.getByText('5 是质数。')).toBeVisible();
  await expect(code).toBeDisabled();
  await expect(page.getByText('参考答案', { exact: true })).toBeVisible();
  await expect
    .poll(() => readTauriInvocations(page, 'practice_save_attempt'))
    .toMatchObject([
      {
        args: {
          attempt: {
            status: 'timed_out',
            mode: 'exam',
            durationMs: 60000,
            questions: [
              {
                position: 1,
                answer: 'B',
                outcome: 'correct',
                firstAnswerAt: expect.any(String),
                snapshot: { flagged: true },
              },
              {
                position: 2,
                answer: 'if True:\n    print(1)',
                outcome: 'review',
                lastAnswerAt: expect.any(String),
              },
            ],
          },
        },
      },
    ]);
  const calls = await readTauriInvocations(page, 'wrong_book_update_from_practice');
  expect(calls).toHaveLength(0);
  await page.getByRole('spinbutton', { name: /自评得分/ }).fill('0.5');
  await page.getByRole('textbox', { name: '失分点' }).fill('边界条件');
  await page.getByRole('button', { name: '保存自评' }).click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回成绩' }).click();
  await expect(page.getByText('1.5 / 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /生成复习卷/ })).toBeVisible();
});

test('exam templates preserve the requested question types and points', async ({ page }) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: { data: questions, total: 2, page: 1, pageSize: 1000, totalPages: 1 },
    practice_get_exam_templates: [
      {
        name: '期末卷',
        bankIds: [1],
        minutes: 5,
        quotas: [{ kind: 'coding', count: 1, points: 8 }],
      },
    ],
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '模拟机考', exact: true }).click();
  await page.getByLabel('已保存的模拟卷模板').selectOption('期末卷');
  await page.getByLabel('编程题题量').fill('2');
  await page.getByRole('button', { name: '开始机考' }).click();
  await expect(page.getByText('编程题需要 2 题，所选题库只有 1 题')).toBeVisible();
  await page.getByLabel('编程题题量').fill('1');
  await page.getByRole('button', { name: '保存模板' }).click();
  await expect(page.getByText('模板列表已保存。')).toBeVisible();
  expect(await readTauriInvocations(page, 'practice_save_exam_templates')).toMatchObject([
    {
      args: {
        templates: [
          {
            name: '期末卷',
            bankIds: [1],
            minutes: 5,
            quotas: [{ kind: 'coding', count: 1, points: 8 }],
          },
        ],
      },
    },
  ]);
  await page.getByRole('button', { name: '开始机考' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: '代码和手推输出' })).toBeVisible();
});
