import { expect, test, type Page } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-11-28T00:00:00Z';
const bank = {
  id: 1,
  name: '反馈测试题库',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const base = { bankId: 1, createdAt: timestamp, updatedAt: timestamp, analysis: null };
const questions = [
  {
    ...base,
    id: 1,
    type: 'single',
    content: '哪个数字是质数？',
    options: [
      { id: 'A', text: '4' },
      { id: 'B', text: '5' },
    ],
    answer: 'B',
    analysis: '5 的正因数只有 1 和 5。',
  },
  {
    ...base,
    id: 2,
    type: 'multiple',
    content: '选出所有偶数。',
    options: [
      { id: 'A', text: '2' },
      { id: 'B', text: '3' },
      { id: 'C', text: '4' },
    ],
    answer: 'A|C',
  },
  {
    ...base,
    id: 3,
    type: 'coding',
    content: '写出程序和手推输出。',
    options: null,
    answer: 'print(1)',
  },
  {
    ...base,
    id: 4,
    type: 'single',
    content: '尚未录入参考答案的题目。',
    options: [
      { id: 'A', text: '正确' },
      { id: 'B', text: '错误' },
    ],
    answer: '',
  },
  {
    ...base,
    id: 5,
    type: 'boolean',
    content: '0 是自然数。',
    options: null,
    answer: '错误',
    analysis: '本题采用自然数从 1 开始的约定。',
  },
  {
    ...base,
    id: 6,
    type: 'fill',
    content: '请填写 2 的正因数：____ 和 ____。',
    options: null,
    answer: '1|2',
  },
];

async function openPractice(page: Page, width = 1280, rows = questions) {
  await page.setViewportSize({ width, height: 760 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: {
      data: rows,
      total: rows.length,
      page: 1,
      pageSize: 1000,
      totalPages: 1,
    },
  });
  await page.goto('/#/practice');
}

const question = (page: Page, number: number) =>
  page.getByRole('article', { name: '第 ' + number + ' 题', exact: true });

test('whole-paper feedback reveals by question type and saves one complete attempt', async ({
  page,
}) => {
  await openPractice(page);
  await page.getByRole('button', { name: /^逐题反馈/ }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  await expect(page.getByRole('region', { name: '整卷题目' }).getByRole('article')).toHaveCount(6);
  const navigator = page.getByRole('complementary', { name: '答题卡' });

  const first = question(page, 1);
  await expect(first.getByRole('button', { name: '检查本题' })).toHaveCount(0);
  await expect(first.getByText('5 的正因数只有 1 和 5。')).toHaveCount(0);
  await first.getByRole('radio', { name: 'A 4' }).check();
  await expect(first.getByText('回答错误', { exact: true })).toBeVisible();
  await expect(first.getByText('参考答案 B')).toBeVisible();
  await expect(first.getByText('5 的正因数只有 1 和 5。')).toBeVisible();
  await expect(first.getByRole('radio', { name: 'A 4' })).toBeDisabled();
  await first.getByRole('button', { name: '标记第 1 题待回看' }).click();
  await expect(
    navigator.getByRole('button', { name: '跳到第 1 题，错误，已标记' }),
  ).toHaveAttribute('data-verdict', 'incorrect');
  await first.getByRole('button', { name: '标记第 1 题待回看' }).click();

  const multiple = question(page, 2);
  await multiple.getByRole('checkbox', { name: 'A 2' }).check();
  await expect(multiple.getByText('参考答案')).toHaveCount(0);
  await expect(navigator.getByRole('button', { name: '跳到第 2 题，已答' })).toBeVisible();
  await expect(navigator.getByRole('button', { name: '跳到第 2 题，已答' })).not.toHaveAttribute(
    'data-verdict',
  );
  await multiple.getByRole('checkbox', { name: 'C 4' }).check();
  await multiple.getByRole('button', { name: '检查本题' }).click();
  await expect(multiple.getByText('回答正确', { exact: true })).toBeVisible();
  await expect(multiple.getByText('参考答案 A、C')).toBeVisible();
  await expect(navigator.getByRole('button', { name: '跳到第 2 题，正确' })).toHaveAttribute(
    'data-verdict',
    'correct',
  );

  const boolean = question(page, 5);
  const trueOption = boolean.getByRole('radio', { name: '正确', exact: true });
  const falseOption = boolean.getByRole('radio', { name: '错误', exact: true });
  await trueOption.press('ArrowRight');
  await expect(falseOption).toBeFocused();
  await expect(falseOption).not.toBeChecked();
  await expect(boolean.getByText('本题采用自然数从 1 开始的约定。')).toHaveCount(0);
  await falseOption.press('Enter');
  await expect(falseOption).toBeChecked();
  await expect(falseOption).toBeDisabled();
  await expect(boolean.getByText('参考答案 错误')).toBeVisible();
  await expect(boolean.getByText('本题采用自然数从 1 开始的约定。')).toBeVisible();
  await expect(boolean.locator('[aria-live="polite"]')).toBeFocused();

  const fill = question(page, 6);
  await fill.getByRole('textbox', { name: '第 1 空' }).fill('1');
  await fill.getByRole('textbox', { name: '第 2 空' }).fill('2');
  await expect(fill.getByText('参考答案', { exact: true })).toHaveCount(0);
  await fill.getByRole('button', { name: '检查本题' }).click();
  await expect(fill.getByText('回答正确', { exact: true })).toBeVisible();
  await expect(fill.getByText('参考答案', { exact: true })).toBeVisible();
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);

  await page.reload();
  await expect(first.getByRole('radio', { name: 'A 4' })).toBeDisabled();
  await expect(multiple.getByRole('button', { name: '已检查' })).toBeDisabled();
  await expect(boolean.getByText('回答正确', { exact: true })).toBeVisible();
  await expect(navigator.getByRole('button', { name: '跳到第 1 题，错误' })).toBeVisible();

  const missing = question(page, 4);
  await missing.getByRole('radio', { name: 'A 正确' }).check();
  await expect(missing.getByText('待补参考答案')).toBeVisible();
  await expect(missing.getByText('回答错误', { exact: true })).toHaveCount(0);
  await expect(missing.locator('[data-result]')).toHaveCount(0);
  await expect(navigator.getByRole('button', { name: '跳到第 4 题，已答' })).toBeVisible();

  await page.getByRole('button', { name: '结束练习', exact: true }).click();
  await page.getByRole('button', { name: '结束并保存', exact: true }).click();
  await expect(page.getByText('练习完成', { exact: true })).toBeVisible();
  await expect
    .poll(() => readTauriInvocations(page, 'practice_save_attempt'))
    .toMatchObject([
      {
        args: {
          attempt: {
            mode: 'ordered',
            status: 'submitted',
            questions: [
              { answer: 'A', outcome: 'incorrect' },
              { answer: ['A', 'C'], outcome: 'correct' },
              { answer: null, outcome: 'unanswered' },
              { answer: 'A', outcome: 'review' },
              { answer: '错误', outcome: 'correct' },
              { answer: ['1', '2'], outcome: 'correct' },
            ],
          },
        },
      },
    ]);
  await page.getByRole('button', { name: '重新选择' }).click();
  await expect(page.getByRole('button', { name: /^逐题反馈/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('single-question practice supports skipping, marked navigation and resuming by question', async ({
  page,
}) => {
  await openPractice(page, 1000);
  await page.getByRole('button', { name: /^单题练习/ }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  const pane = page.getByRole('region', { name: '当前题目' });
  await expect(pane.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '上一题' })).toBeDisabled();
  await page.getByRole('button', { name: '下一题' }).click();
  await expect(question(page, 2)).toBeFocused();
  await page.getByRole('button', { name: '上一题' }).click();
  const first = question(page, 1);
  await expect(first).toBeFocused();
  await first.getByRole('radio', { name: 'A 4' }).check();
  await expect(first.getByRole('button', { name: '检查本题' })).toHaveCount(0);
  await expect(first.getByText('参考答案 B')).toBeVisible();
  await expect(first.getByText('5 的正因数只有 1 和 5。')).toBeVisible();
  await expect(pane.getByRole('article')).toHaveCount(1);
  await expect(question(page, 2)).toHaveCount(0);

  await page.getByRole('button', { name: '下一题' }).click();
  const multiple = question(page, 2);
  await multiple.getByRole('checkbox', { name: 'A 2' }).check();
  await multiple.getByRole('checkbox', { name: 'C 4' }).check();
  await expect(multiple.getByText('参考答案')).toHaveCount(0);
  await multiple.getByRole('button', { name: '检查本题' }).click();
  await expect(multiple.getByText('参考答案 A、C')).toBeVisible();

  await page.getByRole('button', { name: '题号', exact: true }).click();
  const navigator = page.getByRole('dialog', { name: '答题卡' });
  await expect(navigator.getByRole('button', { name: /^跳到第 2 题/ })).toHaveAttribute(
    'aria-current',
    'step',
  );
  await navigator.getByRole('button', { name: /^跳到第 3 题/ }).click();
  const coding = question(page, 3);
  await expect(coding).toBeFocused();
  const codeAnswer = coding.getByRole('textbox', { name: '代码和手推输出' });
  await codeAnswer.fill('print(2)');
  await coding.getByRole('button', { name: '检查本题' }).click();
  await expect(coding.getByText('参考答案', { exact: true })).toBeVisible();
  await expect(codeAnswer).toBeDisabled();
  await expect(coding.getByText('回答错误', { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(pane.getByRole('article')).toHaveCount(1);
  await expect(coding).toBeFocused();
  await expect(codeAnswer).toHaveValue('print(2)');
  await expect(coding.getByRole('button', { name: '已检查' })).toBeVisible();
  await page.getByRole('button', { name: '下一题' }).click();
  await expect(question(page, 4)).toBeFocused();
  await page.getByRole('button', { name: '题号', exact: true }).click();
  await navigator.getByRole('button', { name: /^跳到第 5 题/ }).click();
  const judgment = question(page, 5);
  const correctOption = judgment.getByRole('radio', { name: '错误', exact: true });
  await judgment.getByRole('radio', { name: '正确', exact: true }).press('ArrowRight');
  await expect(correctOption).toBeFocused();
  await expect(judgment.getByText('参考答案')).toHaveCount(0);
  await correctOption.press('Space');
  await expect(judgment.getByText('参考答案 错误')).toBeVisible();
  await expect(judgment.getByText('本题采用自然数从 1 开始的约定。')).toBeVisible();
  await expect(question(page, 6)).toHaveCount(0);

  await page.reload();
  await expect(judgment.getByText('参考答案 错误')).toBeVisible();
  await expect(correctOption).toBeDisabled();
  await page.getByRole('button', { name: '下一题' }).click();
  const fill = question(page, 6);
  await expect(fill).toBeFocused();
  await fill.getByRole('textbox', { name: '第 1 空' }).fill('1');
  await fill.getByRole('textbox', { name: '第 2 空' }).fill('2');
  await expect(fill.getByText('参考答案', { exact: true })).toHaveCount(0);
  await fill.getByRole('button', { name: '检查本题' }).click();
  await expect(fill.getByText('参考答案', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一题' })).toBeDisabled();
});

test('single-question auto-advance acts only on fresh correct checks and remembers its setting', async ({
  page,
}) => {
  const rows = [
    questions[0],
    questions[4],
    questions[1],
    questions[5],
    questions[3],
    questions[4],
    questions[2],
    questions[4],
  ].map((row, index) => ({ ...row, id: index + 1 }));
  await openPractice(page, 1280, rows);
  await page.getByRole('button', { name: /^单题练习/ }).click();
  const preference = page.getByRole('checkbox', { name: '答对后自动下一题' });
  await expect(preference).not.toBeChecked();
  await preference.check();
  await page.reload();
  await expect(preference).toBeChecked();
  await page.getByRole('button', { name: /^逐题反馈/ }).click();
  await expect(preference).toHaveCount(0);
  await page.getByRole('button', { name: /^单题练习/ }).click();
  await expect(preference).toBeChecked();
  await page.getByRole('button', { name: '开始练习' }).click();

  await question(page, 1).getByRole('radio', { name: 'B 5' }).click();
  await expect(question(page, 2)).toBeFocused();
  await page.reload();
  await expect(question(page, 2)).toBeFocused();
  await page.getByRole('button', { name: '上一题' }).click();
  await expect(question(page, 1).getByText('回答正确', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '下一题' }).click();

  const judgment = question(page, 2);
  await judgment.getByRole('radio', { name: '正确', exact: true }).click();
  await expect(judgment.getByText('回答错误', { exact: true })).toBeVisible();
  await expect(judgment.getByText('本题采用自然数从 1 开始的约定。')).toBeVisible();
  await page.getByRole('button', { name: '下一题' }).click();

  const multiple = question(page, 3);
  await multiple.getByRole('checkbox', { name: 'A 2' }).check();
  await multiple.getByRole('checkbox', { name: 'C 4' }).check();
  await multiple.getByRole('button', { name: '检查本题' }).click();
  await expect(question(page, 4)).toBeFocused();

  const fill = question(page, 4);
  await fill.getByRole('textbox', { name: '第 1 空' }).fill('1');
  await fill.getByRole('textbox', { name: '第 2 空' }).fill('2');
  await fill.getByRole('button', { name: '检查本题' }).click();
  await expect(question(page, 5)).toBeFocused();
  await question(page, 5).getByRole('radio', { name: 'A 正确' }).click();
  await expect(question(page, 5).getByText('待补参考答案', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '下一题' }).click();
  await question(page, 6).getByRole('radio', { name: '错误', exact: true }).press('Space');

  const coding = question(page, 7);
  await expect(coding).toBeFocused();
  await coding.getByRole('textbox', { name: '代码和手推输出' }).fill('print(1)');
  await coding.getByRole('button', { name: '检查本题' }).click();
  await expect(coding.getByRole('button', { name: '已检查' })).toBeVisible();
  await page.getByRole('button', { name: '下一题' }).click();
  const last = question(page, 8);
  await last.getByRole('radio', { name: '错误', exact: true }).click();
  await expect(last.getByText('回答正确', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一题' })).toBeDisabled();
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);
});
