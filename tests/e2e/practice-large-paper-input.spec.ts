import { expect, test } from '@playwright/test';
import { injectTauriMock } from './helpers/tauri-mock';

test('typing on a large merged paper preserves the latest answer without saving every keystroke', async ({
  page,
}) => {
  const date = '2026-12-01T00:00:00Z';
  const banks = [1, 2, 3, 4].map((id) => ({
    id,
    name: '作业 ' + id,
    subject: '数据科学导论',
    createdAt: date,
    updatedAt: date,
  }));
  const questions = Array.from({ length: 48 }, (_, index) => ({
    id: index + 1,
    bankId: 1,
    type: index < 44 ? 'single' : 'short',
    content: index < 44 ? '用 **样本** 判断指标 $x_i$ 的变化。' : '说明你的分析步骤。',
    options:
      index < 44
        ? [
            { id: 'A', text: '**甲**' },
            { id: 'B', text: '乙' },
          ]
        : null,
    answer: index < 44 ? 'A' : '先说明样本，再解释结果。',
    createdAt: date,
    updatedAt: date,
  }));
  await injectTauriMock(page, {
    question_bank_get_all: banks,
    question_get_by_bank_id: { data: questions, total: 48, page: 1, pageSize: 48, totalPages: 1 },
  });
  await page.goto('/#/practice');
  await page.evaluate(() => {
    const bridge = window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (
          command: string,
          args: { bankId: number },
        ) => Promise<{ data: { id: number; bankId: number }[] }>;
      };
    };
    const invoke = bridge.__TAURI_INTERNALS__.invoke;
    bridge.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await invoke(command, args);
      if (command !== 'question_get_by_bank_id') return result;
      const bankId = args.bankId;
      return {
        ...result,
        data: result.data.map((q) => ({ ...q, id: 100 * bankId + q.id, bankId })),
      };
    };
  });
  await page.getByRole('button', { name: /^逐题反馈/ }).click();
  await page.getByRole('button', { name: '数据科学导论科目合练' }).click();
  await page.getByRole('button', { name: '开始合练' }).click();
  const paper = page.getByRole('region', { name: '整卷题目' });
  await expect(paper.getByRole('article')).toHaveCount(192);
  const firstShort = paper.getByRole('article', { name: '第 177 题', exact: true });
  const answer = firstShort.getByRole('textbox', { name: '简答题答案' });
  await answer.focus();

  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'questpilot.practice-drafts') {
        const writes = Number(sessionStorage.getItem('test-draft-writes') ?? 0);
        setItem.call(sessionStorage, 'test-draft-writes', String(writes + 1));
      }
      setItem.call(this, key, value);
    };
  });

  const text = '先清洗样本，再检查缺失值';
  for (const character of text) await page.keyboard.insertText(character);
  await expect(answer).toHaveValue(text);
  await expect(page.getByText('已答 1 / 192', { exact: true })).toBeVisible();
  const draftWrites = () =>
    page.evaluate(() => Number(sessionStorage.getItem('test-draft-writes')));
  expect(await draftWrites()).toBe(0);
  await page.clock.runFor(500);
  expect(await draftWrites()).toBe(1);

  const suffix = '，并核查结果。';
  await page.keyboard.insertText(suffix);
  await page.reload();
  await expect(answer).toHaveValue(text + suffix);
  await page.clock.resume();
  await firstShort.getByRole('button', { name: '检查本题' }).click();
  await expect(firstShort.getByText('对照参考答案自评')).toBeVisible();
});
