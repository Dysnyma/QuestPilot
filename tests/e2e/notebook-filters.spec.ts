import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const date = '2026-12-10T02:12:00Z';
const banks = ['数据科学', '数据科学', '接口技术'].map((subject, i) => ({
  id: i + 1,
  subject,
  name: i === 1 ? '作业二' : '作业一',
  createdAt: date,
  updatedAt: date,
}));
const data = Array.from({ length: 14 }, (_, i) => {
  const questionId = 101 + i;
  const bankId = i < 2 ? 1 : i < 4 ? 2 : 3;
  return {
    bankId,
    questionId,
    wrongCount: i === 2 ? 3 : 1,
    correctCount: 0,
    addedAt: date,
    lastWrongAt: date,
    question: {
      id: questionId,
      bankId,
      type: i % 2 ? 'boolean' : 'fill',
      content: '题干' + questionId,
      options: null,
      answer: i % 2 ? '正确' : '计算',
      analysis: null,
      createdAt: date,
      updatedAt: date,
    },
  };
});
const overrides = {
  question_bank_get_all: banks,
  wrong_book_get_items: { data, total: data.length, page: 1, pageSize: 1000, totalPages: 1 },
  stats_get_marked_questions: data.map((item) => ({
    bankId: item.bankId,
    questionId: item.questionId,
    subject: banks[item.bankId - 1].subject,
    bankName: banks[item.bankId - 1].name,
    questionType: item.question.type,
    content: item.question.content,
    submitted: item.wrongCount,
    drafts: 0,
    lastSubmission: date,
  })),
};

test.use({ deviceScaleFactor: 1.75, viewport: { width: 950, height: 650 } });
for (const path of ['wrong-book', 'marked']) {
  test(path + ' combines subject, multiple banks, types and repeat filters', async ({ page }) => {
    await injectTauriSmokeHarness(page, overrides);
    await page.goto('/#/' + path);
    const result = page
      .getByRole('status', { includeHidden: true })
      .filter({ hasText: '筛选结果' });
    await expect(result).toContainText('14 题');
    await page.getByRole('button', { name: /数据科学 4/ }).click();
    await page.getByRole('button', { name: '筛选题库' }).click();
    await page.getByRole('menuitemcheckbox', { name: /作业一/ }).click();
    await expect(result).toContainText('2 题');
    await page.getByRole('menuitemcheckbox', { name: /作业二/ }).click();
    await page.keyboard.press('Escape');
    await expect(result).toContainText('4 题');
    await page.getByRole('button', { name: /填空题 2/ }).click();
    await expect(result).toContainText('2 题');
    await page.getByRole('button', { name: /判断题 2/ }).click();
    await expect(result).toContainText('4 题');
    await page.getByRole('searchbox').fill('作业二 #103');
    await expect(result).toContainText('1 题');
    await page.getByRole('checkbox', { name: /只看反复/ }).check();
    await expect(page.getByText('题干103')).toBeVisible();
    await page.getByRole('button', { name: /接口技术 10/ }).click();
    await expect(result).toContainText('10 题');
    await expect(page.getByRole('checkbox', { name: /只看反复/ })).not.toBeChecked();
    await expect(page.getByRole('searchbox')).toHaveValue('');
    await page.getByRole('button', { name: '重置筛选' }).click();
    await page.getByRole('combobox', { name: '排序方式' }).selectOption('count');
    await expect(page.getByRole('button', { name: /查看题目/ }).first()).toHaveAccessibleName(
      /103/,
    );
    await expect(
      page
        .getByRole('main')
        .locator('div')
        .first()
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).resolves.toBeLessThanOrEqual(1);
  });
}

test('wrong practice and removal use the filtered IDs, not the entire bank', async ({ page }) => {
  await injectTauriSmokeHarness(page, overrides);
  await page.goto('/#/wrong-book');
  await page.getByRole('button', { name: /数据科学 4/ }).click();
  await page.getByRole('button', { name: /填空题 2/ }).click();
  await page.getByRole('button', { name: '移除筛选结果' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  expect(await readTauriInvocations(page, 'wrong_book_remove_filtered')).toHaveLength(0);
  await page.getByRole('button', { name: /随机练错题/ }).click();
  const articles = page.locator('article[data-question-id]');
  await expect(articles).toHaveCount(2);
  expect(
    (
      await articles.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-question-id')))
    ).sort(),
  ).toEqual(['101', '103']);
  await page.getByRole('link', { name: '错题本' }).click();
  await expect(page.getByRole('button', { name: /填空题 2/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: '移除筛选结果' }).click();
  await page.getByRole('button', { name: '确认移除' }).click();
  await expect
    .poll(() => readTauriInvocations(page, 'wrong_book_remove_filtered'))
    .toMatchObject([{ args: { questionIds: [103, 101] } }]);
  expect(await readTauriInvocations(page, 'wrong_book_clear')).toHaveLength(0);
});
