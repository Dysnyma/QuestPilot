import { expect, test, type Page } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-11-28T00:00:00Z';
const bank = {
  id: 1,
  name: '作业二',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const questions = Array.from({ length: 59 }, (_, index) => ({
  id: index + 1,
  bankId: 1,
  type: 'single',
  content: '数据预处理习题 ' + (index + 1) + '：如何判断记录是否需要清理？',
  options: [
    { id: 'A', text: '检查缺失、异常和重复' },
    { id: 'B', text: '直接清空原始数据' },
    { id: 'C', text: '统一改成同一个值' },
    { id: 'D', text: '只看字段名称' },
  ],
  answer: 'A',
  analysis: null,
  createdAt: timestamp,
  updatedAt: timestamp,
}));

async function startPractice(page: Page, width: number) {
  await page.setViewportSize({ width, height: 760 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: {
      data: questions,
      total: questions.length,
      page: 1,
      pageSize: 1000,
      totalPages: 1,
    },
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '开始练习' }).click();
  await expect(page.getByRole('region', { name: '整卷题目' }).getByRole('article')).toHaveCount(59);
}

async function expectQuestionClear(page: Page, number: number) {
  const pane = page.getByRole('region', { name: '整卷题目' });
  const article = pane.getByRole('article', { name: '第 ' + number + ' 题', exact: true });
  await expect(article).toBeFocused();
  await expect
    .poll(async () => {
      const toolbar = await page.getByLabel('试卷工具条').boundingBox();
      const viewport = await pane.boundingBox();
      const text = await article.locator('p').first().boundingBox();
      return !!(
        toolbar &&
        viewport &&
        text &&
        toolbar.y + toolbar.height <= viewport.y + 1 &&
        text.y >= viewport.y &&
        text.y + text.height <= viewport.y + viewport.height
      );
    })
    .toBe(true);
}

test('wide windows reserve separate space for the toolbar and answer navigator', async ({
  page,
}, testInfo) => {
  await startPractice(page, 1280);
  const navigator = page.getByRole('complementary', { name: '答题卡' });
  await expect(navigator).toBeVisible();
  const toolbar = page.getByLabel('试卷工具条');
  const initial = await toolbar.boundingBox();
  for (const number of [1, 30, 59]) {
    await navigator.getByRole('button', { name: new RegExp('^跳到第 ' + number + ' 题') }).click();
    await expectQuestionClear(page, number);
    expect(await toolbar.boundingBox()).toEqual(initial);
  }

  await page.getByRole('button', { name: '答题卡', exact: true }).click();
  await expect(navigator).toBeHidden();
  await page.getByRole('button', { name: '答题卡', exact: true }).click();
  await navigator.getByRole('button', { name: /^跳到第 1 题/ }).click();
  await expectQuestionClear(page, 1);
  const firstQuestion = page.getByRole('article', { name: '第 1 题', exact: true });
  const firstOption = firstQuestion.getByRole('radio').first();
  await firstOption.check();
  await firstOption.press('ArrowDown');
  await expect(firstQuestion.getByRole('radio').nth(1)).toBeChecked();
  await expect(navigator.getByRole('button', { name: /^跳到第 1 题，已答/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('wide.png'), animations: 'disabled' });
});

test('narrow windows close the question drawer and focus the destination', async ({
  page,
}, testInfo) => {
  await startPractice(page, 1000);
  await expect(page.getByRole('complementary', { name: '答题卡' })).toBeHidden();
  const trigger = page.getByRole('button', { name: '题号', exact: true });
  const drawer = page.getByRole('dialog', { name: '答题卡' });
  await trigger.click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  for (const number of [30, 59, 1]) {
    await trigger.click();
    await drawer.getByRole('button', { name: new RegExp('^跳到第 ' + number + ' 题') }).click();
    await expect(drawer).toBeHidden();
    await expectQuestionClear(page, number);
  }
  await page.getByRole('button', { name: '标记第 1 题待回看' }).click();
  await trigger.click();
  await drawer.getByRole('button', { name: '待回看 1', exact: true }).click();
  await expect(drawer.getByRole('button', { name: /^跳到第 \d+ 题/ })).toHaveCount(1);
  await drawer.getByRole('button', { name: /^跳到第 1 题.*已标记/ }).click();
  await expectQuestionClear(page, 1);
  await page.screenshot({ path: testInfo.outputPath('narrow.png'), animations: 'disabled' });
});

test('submission check returns to flagged and unanswered questions before saving', async ({
  page,
}) => {
  await startPractice(page, 1280);
  const navigator = page.getByRole('complementary', { name: '答题卡' });
  const firstQuestion = page.getByRole('article', { name: '第 1 题', exact: true });
  await firstQuestion.getByRole('radio').first().check();
  await firstQuestion.getByRole('button', { name: '标记第 1 题待回看' }).click();
  await expect(navigator.getByRole('progressbar', { name: '答题进度' })).toHaveAttribute(
    'aria-valuenow',
    '1',
  );

  const submit = page.getByRole('button', { name: '提交练习', exact: true });
  const review = page.getByRole('alertdialog', { name: '提交前检查' });
  await submit.click();
  await expect(review.getByRole('button', { name: '继续答题' })).toBeFocused();
  await expect(review.getByText('58', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: '检查待回看题' }).click();
  await expect(review).toBeHidden();
  await expectQuestionClear(page, 1);
  await expect(navigator.getByRole('button', { name: '待回看 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(navigator.getByRole('button', { name: /^跳到第 \d+ 题/ })).toHaveCount(1);

  await submit.click();
  await review.getByRole('button', { name: '检查未答题' }).click();
  await expectQuestionClear(page, 2);
  await expect(navigator.getByRole('button', { name: '未答 58', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(navigator.getByRole('button', { name: /^跳到第 1 题/ })).toHaveCount(0);
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);

  await submit.click();
  await review.getByRole('button', { name: '确认提交' }).click();
  await expect(page.getByText('练习完成', { exact: true })).toBeVisible();
  await expect.poll(() => readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(1);
});
