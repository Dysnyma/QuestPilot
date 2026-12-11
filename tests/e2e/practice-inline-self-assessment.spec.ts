import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const date = '2026-11-30T00:00:00Z';
const bank = { id: 1, name: '主观题练习', description: null, createdAt: date, updatedAt: date };
const base = {
  bankId: 1,
  points: 5,
  options: null,
  analysis: null,
  createdAt: date,
  updatedAt: date,
};
const questions = [
  {
    ...base,
    id: 1,
    type: 'short',
    content: '解释整数转换的步骤。',
    answer: '先检查输入，再转换成整数。',
    rubric: '- 检查输入\n- 解释转换步骤',
  },
  {
    ...base,
    id: 2,
    type: 'coding',
    content: '写出求余的代码和手推输出。',
    answer: 'print(23 % 4)\n输出为 3。',
    rubric: null,
  },
];
const rows = [
  { questionId: 1, score: null, note: '漏写转换步骤', checkedPoints: ['检查输入'] },
  { questionId: 2, score: 2.5, note: '漏写手推输出', checkedPoints: ['代码逻辑符合题目要求'] },
];

test('subjective question checklists resume and save in the same practice attempt', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 760 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: { data: questions, total: 2, page: 1, pageSize: 100, totalPages: 1 },
    practice_get_self_assessments: rows,
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: /^单题练习/ }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  const short = page.getByRole('article', { name: '第 1 题', exact: true });
  await short.getByRole('textbox', { name: '简答题答案' }).fill('先检查输入');
  await expect(short.getByRole('group', { name: '离线自评' })).toHaveCount(0);
  await short.getByRole('button', { name: '检查本题' }).click();
  await expect(short.getByText('参考答案', { exact: true })).toBeVisible();
  const shortReview = short.getByRole('group', { name: '离线自评' });
  await shortReview.getByRole('checkbox', { name: '检查输入', exact: true }).check();
  await shortReview.getByRole('textbox', { name: '失分点' }).fill(rows[0].note);
  await expect(shortReview.getByRole('spinbutton')).toHaveValue('');
  await page.getByRole('button', { name: '下一题' }).click();

  const coding = page.getByRole('article', { name: '第 2 题', exact: true });
  await coding.getByRole('textbox', { name: '代码和手推输出' }).fill('print(23 % 4)');
  await coding.getByRole('button', { name: '检查本题' }).click();
  await expect(coding.getByText('参考答案', { exact: true })).toBeVisible();
  const codeReview = coding.getByRole('group', { name: '离线自评' });
  await codeReview.getByRole('checkbox', { name: rows[1].checkedPoints[0] }).check();
  await codeReview.getByRole('textbox', { name: '失分点' }).fill(rows[1].note);
  await codeReview.getByRole('spinbutton').fill('6');
  await page.getByRole('button', { name: '结束练习' }).click();
  await expect(page.getByRole('button', { name: '结束并保存' })).toBeDisabled();
  await page.getByRole('button', { name: '修正第 2 题自评分数' }).click();
  await codeReview.getByRole('spinbutton').fill('2.5');

  await page.reload();
  await expect(codeReview.getByRole('checkbox', { name: rows[1].checkedPoints[0] })).toBeChecked();
  await expect(codeReview.getByRole('textbox', { name: '失分点' })).toHaveValue(rows[1].note);
  await expect(codeReview.getByRole('spinbutton')).toHaveValue('2.5');
  await page.getByRole('button', { name: '上一题' }).click();
  await expect(shortReview.getByRole('checkbox', { name: '检查输入', exact: true })).toBeChecked();
  await expect(shortReview.getByRole('textbox', { name: '失分点' })).toHaveValue(rows[0].note);

  expect(await readTauriInvocations(page, 'practice_save_self_assessment')).toHaveLength(0);
  await page.getByRole('button', { name: '结束练习' }).click();
  await page.getByRole('button', { name: '结束并保存' }).click();
  await expect(page.getByText('已有自评', { exact: true })).toBeVisible();
  await expect
    .poll(() => readTauriInvocations(page, 'practice_save_attempt'))
    .toMatchObject([
      {
        args: {
          attempt: {
            selfAssessments: rows,
            questions: [
              { questionId: 1, outcome: 'review', isCorrect: null },
              { questionId: 2, outcome: 'review', isCorrect: null },
            ],
          },
        },
      },
    ]);
  expect(await readTauriInvocations(page, 'grading_run_code')).toHaveLength(0);
});
