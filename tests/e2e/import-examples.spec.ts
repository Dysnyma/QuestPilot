import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const createdAt = '2026-01-01T00:00:00Z';
const bank = { id: 1, name: '导入测试', description: null, createdAt, updatedAt: createdAt };
const example = readFileSync('README.md', 'utf8')
  .replace(/\r\n/g, '\n')
  .split('```json\n')[1]
  .split('```')[0];
const answers = ['B', 'A|C', '正确', '2|3', '1 只有一个正因数，而质数恰好有两个正因数。'];

for (const [name, format, data, count] of [
  ['README', 'JSON', example, 1],
  ['示例.json', 'JSON', readFileSync('docs/导入模板/示例.json', 'utf8'), 6],
  ['示例.toml', 'TOML', readFileSync('docs/导入模板/示例.toml', 'utf8'), 5],
] as const) {
  test(name + ' 可预览并导入，保留题型和答案', async ({ page }) => {
    await injectTauriSmokeHarness(page, {
      question_bank_get_all: [bank],
      question_create_batch: { success: count, failed: 0, errors: [] },
    });
    await page.goto('/#/import/structured');
    await page
      .getByText(format + ' 批量导入', { exact: true })
      .first()
      .click();
    await page.locator('textarea').first().fill(data);
    await page.getByRole('button', { name: '解析 ' + format }).click();
    await page.getByRole('combobox').selectOption('1');
    await page.getByRole('button', { name: '导入到题库 (' + count + ' 道)' }).click();
    const calls = () => readTauriInvocations(page, 'question_create_batch');
    await expect.poll(calls).toHaveLength(1);
    const [call] = await calls();
    const rows = call.args.questions as { type: string; answer: string }[];
    expect(rows.map((row) => row.type)).toEqual(
      ['single', 'multiple', 'boolean', 'fill', 'short', 'coding'].slice(0, count),
    );
    expect(rows.slice(0, 5).map((row) => row.answer)).toEqual(answers.slice(0, count));
  });
}
