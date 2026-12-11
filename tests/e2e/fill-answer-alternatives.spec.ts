import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

test('fill review flags link to the original answer editor', async ({ page }) => {
  const date = '2026-11-30T09:00:00Z';
  const bank = {
    id: 1,
    name: '填空练习',
    description: null,
    createdAt: date,
    updatedAt: date,
    questionCount: 1,
  };
  const sourceMeta = {
    platform: 'chaoxing',
    blank_count: 2,
    fill_answers: [['append()', 'append'], ['a | b']],
  };
  const question = {
    id: 1,
    bankId: 1,
    type: 'fill',
    content: '写出列表方法 ____ 和表达式 ____。',
    answer: 'append()|a | b',
    options: null,
    analysis: null,
    sourceMeta,
    createdAt: date,
    updatedAt: date,
  };
  const updated = {
    ...sourceMeta,
    fill_answers: [
      ['append()', 'append'],
      ['a | b', 'a|b'],
    ],
  };
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_id: question,
    question_get_by_bank_id: { data: [question], total: 1, page: 1, pageSize: 100, totalPages: 1 },
    question_update: { ...question, sourceMeta: updated },
  });

  await page.goto('/#/practice');
  await page.getByRole('button', { name: /^逐题反馈/ }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('textbox', { name: '第 1 空', exact: true }).fill('append');
  await page.getByRole('textbox', { name: '第 2 空', exact: true }).fill('a|b');
  await expect(page.getByRole('button', { name: '标记判分存疑' })).toHaveCount(0);
  await page.getByRole('button', { name: '检查本题' }).click();
  await expect(page.getByText('第 1 空：append() 或 append')).toBeVisible();
  await page.getByRole('button', { name: '标记判分存疑' }).click();
  await page.goto('/#/dashboard');
  await page.getByRole('link', { name: '编辑可接受答案' }).click();
  const editor = page.getByRole('dialog', { name: '编辑题目' });
  await expect(editor.getByRole('textbox', { name: '第 1 空的可接受答案' })).toHaveValue(
    'append()\nappend',
  );
  await editor.getByRole('textbox', { name: '第 2 空的可接受答案' }).fill('a | b\na|b');
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  await expect(editor).toBeHidden();
  expect(await readTauriInvocations(page, 'question_update')).toMatchObject([
    { args: { id: 1, data: { answer: question.answer, sourceMeta: updated } } },
  ]);
  await page.goto('/#/dashboard');
  await expect(page.getByRole('heading', { name: '填空判分待核查' })).toHaveCount(0);
});

test('manual entry saves multiple accepted spellings for each blank', async ({ page }) => {
  const date = '2026-11-30T09:00:00Z';
  const bank = { id: 1, name: '填空练习', description: null, createdAt: date, updatedAt: date };
  const content = '填写列表方法 ____ 和表达式 ____。';
  const sourceMeta = {
    blank_count: 2,
    fill_answers: [
      ['append()', 'append'],
      ['a|b', 'a | b'],
    ],
  };
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_create: {
      id: 1,
      bankId: 1,
      type: 'fill',
      content,
      answer: 'append()|a|b',
      options: null,
      analysis: null,
      sourceMeta,
      createdAt: date,
      updatedAt: date,
    },
  });
  await page.goto('/#/import/manual?bankId=1');
  await page.getByRole('button', { name: '填空题', exact: true }).click();
  await page.getByPlaceholder('在此输入题干内容...').fill(content);
  await page.getByRole('textbox', { name: '第 1 空的可接受答案' }).fill('append()\nappend');
  await page.getByRole('textbox', { name: '第 2 空的可接受答案' }).fill('a|b\na | b');
  await page.getByRole('button', { name: '立即提交', exact: true }).click();
  await expect(page.getByText('题目提交成功', { exact: true })).toBeVisible();
  expect(await readTauriInvocations(page, 'question_create')).toMatchObject([
    { args: { bankId: 1, data: { content, answer: 'append()|a|b', sourceMeta } } },
  ]);
});
