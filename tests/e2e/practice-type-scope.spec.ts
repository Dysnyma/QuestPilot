import { expect, test, type Page } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const date = '2026-11-30T09:00:00Z';
const bank = { description: null, subject: '数据科学', createdAt: date, updatedAt: date };
const banks = [
  { ...bank, id: 1, name: '作业一' },
  { ...bank, id: 2, name: '作业二' },
  { ...bank, id: 3, name: '作业三' },
  { ...bank, id: 4, name: '其他课程', subject: '统计学' },
];
const question = (id: number, bankId: number, type: string, content: string) => ({
  id,
  bankId,
  type,
  content,
  createdAt: date,
  updatedAt: date,
  analysis: null,
  options:
    type === 'single'
      ? [
          { id: 'A', text: '选项甲' },
          { id: 'B', text: '选项乙' },
        ]
      : null,
  answer: type === 'boolean' ? '正确' : type === 'single' ? 'A' : 'append',
});
const bankQuestions = {
  1: [
    question(1, 1, 'boolean', '作业一判断'),
    question(9, 1, 'single', '作业一单选'),
    question(3, 1, 'fill', '填写 ____。'),
  ],
  2: [question(4, 2, 'boolean', '作业二判断'), question(8, 2, 'single', '作业二单选')],
  3: [question(5, 3, 'boolean', '作业三判断')],
  4: [question(6, 4, 'boolean', '统计学判断')],
};
const paged = (questions: (typeof bankQuestions)[1]) => ({
  data: questions,
  total: questions.length,
  page: 1,
  pageSize: 1000,
  totalPages: 1,
});

async function openPractice(page: Page) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: banks,
    question_get_by_bank_id: paged(bankQuestions[1]),
  });
  await page.goto('/#/practice');
  await page.getByRole('heading', { name: '作业一', exact: true }).waitFor();
}

test('one bank supports a subset, a single type and the original all-type order', async ({
  page,
}) => {
  await openPractice(page);
  const card = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: '作业一', exact: true }) });
  const start = card.getByRole('button', { name: '开始练习', exact: true });
  const types = page.getByRole('group', { name: '练习题型' });
  const selectAll = types.getByRole('checkbox', { name: '全选题型', exact: true });
  await expect(selectAll).toBeChecked();
  await selectAll.uncheck();
  await expect(start).toBeDisabled();

  await types.getByRole('checkbox', { name: '编程题', exact: true }).check();
  await start.click();
  await expect(page.getByText('所选题库没有符合题型筛选的题目，请调整题型。')).toBeVisible();
  await types.getByRole('checkbox', { name: '编程题', exact: true }).uncheck();
  await types.getByRole('checkbox', { name: '判断题', exact: true }).check();
  await types.getByRole('checkbox', { name: '填空题', exact: true }).check();
  await start.click();
  const paper = page.getByRole('region', { name: '整卷题目' });
  const articles = paper.getByRole('article');
  await expect(articles).toHaveCount(2);
  await expect(articles.nth(0)).toContainText('作业一判断');
  await expect(articles.nth(1)).toContainText('填写 ____。');
  await expect(paper.getByText('作业一单选')).toHaveCount(0);
  await page.getByRole('button', { name: '暂存换题库' }).click();

  await expect(selectAll).toBeChecked();
  await selectAll.uncheck();
  await types.getByRole('checkbox', { name: '单选题', exact: true }).check();
  await start.click();
  await expect(articles).toHaveCount(1);
  await expect(articles.first()).toContainText('作业一单选');
  await page.getByRole('button', { name: '暂存换题库' }).click();

  await start.click();
  await expect(articles).toHaveCount(3);
  await expect(articles.nth(0)).toContainText('作业一判断');
  await expect(articles.nth(1)).toContainText('填写 ____。');
  await expect(articles.nth(2)).toContainText('作业一单选');
});

test('a subject merge groups selected banks by type and retains per-question origins', async ({
  page,
}) => {
  await openPractice(page);
  const installPageOverrides = async () =>
    page.evaluate(
      (data) => {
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
          const id = Number(args?.bankId) as keyof typeof data;
          return command === 'question_get_by_bank_id' && data[id] ? data[id] : result;
        };
      },
      {
        1: paged(bankQuestions[1]),
        2: paged(bankQuestions[2]),
        3: paged(bankQuestions[3]),
        4: paged(bankQuestions[4]),
      },
    );
  await installPageOverrides();
  const types = page.getByRole('group', { name: '练习题型' });
  await types.getByRole('checkbox', { name: '全选题型', exact: true }).uncheck();
  await types.getByRole('checkbox', { name: '单选题', exact: true }).check();
  await types.getByRole('checkbox', { name: '判断题', exact: true }).check();
  await page.getByRole('button', { name: '数据科学科目合练', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: '数据科学科目合练' });
  await expect(chooser.getByRole('checkbox', { name: '其他课程' })).toHaveCount(0);
  await chooser.getByRole('checkbox', { name: '作业三', exact: true }).uncheck();
  await chooser.getByRole('checkbox', { name: '作业二', exact: true }).uncheck();
  await expect(chooser.getByRole('button', { name: '开始合练' })).toBeDisabled();
  await chooser.getByRole('checkbox', { name: '作业二', exact: true }).check();
  await chooser.getByRole('button', { name: '开始合练' }).click();

  const paper = page.getByRole('region', { name: '整卷题目' });
  const articles = paper.getByRole('article');
  await expect(articles).toHaveCount(4);
  await expect(articles.nth(0)).toContainText('作业一单选');
  await expect(articles.nth(1)).toContainText('作业二单选');
  await expect(articles.nth(2)).toContainText('作业一判断');
  await expect(articles.nth(3)).toContainText('作业二判断');
  await expect(articles.nth(0)).toContainText('来源题库 · 作业一');
  await expect(articles.nth(1)).toContainText('来源题库 · 作业二');
  await expect(articles.nth(2).getByRole('heading', { name: '判断题 2 题' })).toBeVisible();
  await articles
    .nth(1)
    .getByRole('radio', { name: /选项甲/ })
    .check();
  await page.getByRole('button', { name: '暂存换题库' }).click();
  await page.getByRole('button', { name: '继续练习', exact: true }).click();
  await expect(articles.nth(1).getByRole('radio', { name: /选项甲/ })).toBeChecked();
  await page.getByRole('button', { name: '提交练习', exact: true }).click();
  await page.getByRole('button', { name: '确认提交', exact: true }).click();
  await expect(
    page.getByRole('list', { name: '复盘题目' }).getByText('来源题库 · 作业二'),
  ).toHaveCount(2);
  await expect
    .poll(() => readTauriInvocations(page, 'practice_save_attempt'))
    .toMatchObject([
      {
        args: {
          attempt: {
            questions: [
              { questionId: 9, bankId: 1, position: 1 },
              { questionId: 8, bankId: 2, position: 2, outcome: 'correct' },
              { questionId: 1, bankId: 1, position: 3 },
              { questionId: 4, bankId: 2, position: 4 },
            ],
          },
        },
      },
    ]);
  await page.getByRole('button', { name: '再练一次' }).click();
  await expect(articles).toHaveCount(4);
  await expect(articles.nth(3)).toContainText('作业二判断');
});
