import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const base64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const png = 'data:image/png;base64,' + base64;
const digest = 'a'.repeat(64);
const ref = '(qp-img-' + digest + ')';
const createdAt = '2026-01-01T00:00:00Z';
const bank = { id: 1, name: '图题测试', description: null, createdAt, updatedAt: createdAt };

test.use({ deviceScaleFactor: 1.75, viewport: { width: 1463, height: 850 } });

test('选择 JSON 文件，预览大图后将完整图片交给批量导入', async ({ page }) => {
  const picture =
    '![示意图](data:image/png;base64,' +
    readFileSync('src-tauri/icons/icon.png').toString('base64') +
    ')';
  const item = { type: 'short', content: '看图作答', answer: picture };
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    json_select_file: 'test.json',
    read_text_file: JSON.stringify([item]),
    question_create_batch: { success: 1, failed: 0, errors: [] },
  });
  await page.goto('/#/import/structured');
  await page.getByText('JSON 批量导入', { exact: true }).first().click();
  await page.getByRole('button', { name: '选择文件', exact: true }).click();
  await expect(page.getByAltText('示意图')).toBeVisible();
  await page.getByRole('combobox').selectOption('1');
  await page.getByRole('button', { name: /导入到题库/ }).click();
  const calls = () => readTauriInvocations(page, 'question_create_batch');
  await expect.poll(calls).toHaveLength(1);
  const [call] = await calls();
  expect(call.args.questions).toMatchObject([item]);
});

test('题干和选项共用离线题图，放大不作答，检查后显示解析图', async ({ page }) => {
  const row = {
    id: 1,
    bankId: 1,
    type: 'single',
    content: '看图 ![题干图]' + ref,
    options: [
      { id: 'A', text: '![选项图]' + ref },
      { id: 'B', text: '以上都不对' },
    ],
    answer: 'A',
    analysis: '![解析图]' + ref,
    createdAt,
    updatedAt: createdAt,
  };
  await injectTauriSmokeHarness(page, {
    question_image_get: png,
    question_bank_get_all: [bank],
    question_get_by_bank_id: { data: [row], total: 1, page: 1, pageSize: 1000, totalPages: 1 },
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: /^逐题反馈/ }).click();
  await page.getByRole('button', { name: '开始练习' }).click();
  await expect(page.getByAltText('题干图')).toBeVisible();
  await page.getByRole('button', { name: '放大查看选项图' }).click();
  await expect(page.getByRole('dialog').getByAltText('选项图')).toBeVisible();
  await page.getByRole('button', { name: '查看原图' }).click();
  await page.getByRole('button', { name: '关闭图片' }).click();
  await expect(page.getByRole('radio').first()).not.toBeChecked();
  await expect(page.getByAltText('解析图')).toHaveCount(0);
  await page.getByRole('radio').first().check();
  await expect(page.getByAltText('解析图')).toBeVisible();
  const calls = (await readTauriInvocations(page)).filter(
    (x) => x.command === 'question_image_get',
  );
  expect(calls).toHaveLength(1);
});

test('手动录入支持选图、粘贴和删除，保留题干', async ({ page }) => {
  await injectTauriSmokeHarness(page);
  await page.goto('/#/manual-entry');
  const stem = page.getByPlaceholder('在此输入题干内容...');
  await stem.fill('观察');
  await stem.press('End');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: '图.png',
      mimeType: 'image/png',
      buffer: Buffer.from(base64, 'base64'),
    });
  await expect(stem).toHaveValue('观察【图1】');
  await expect(page.getByAltText('题图')).toBeVisible();
  await page.getByRole('button', { name: '删除图片 1' }).click();
  await expect(stem).toHaveValue('观察');
  // Removing the previous image moved focus to its button. Choose the paste position explicitly.
  await stem.press('End');
  await stem.evaluate((element, data) => {
    const clipboardData = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    clipboardData.items.add(new File([bytes], 'clip.png', { type: 'image/png' }));
    element.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
    );
  }, base64);
  await expect(stem).toHaveValue('观察【图1】');
  await expect(page.getByAltText('题图')).toBeVisible();
});

test('JSON 批量导入预览题干、选项和解析，编辑器隐藏图片编码', async ({ page }) => {
  await injectTauriSmokeHarness(page);
  await page.goto('/#/import/structured');
  await page.getByText('JSON 批量导入', { exact: true }).first().click();
  const editor = page.locator('textarea').first();
  await editor.fill(
    JSON.stringify([
      {
        type: 'single',
        content: '图示 ![题干图](' + png + ')',
        options: ['![选项图](' + png + ')', 'B'],
        answer: 'A',
        analysis: '![解析图](' + png + ')',
      },
    ]),
  );
  await expect(editor).not.toHaveValue(/base64/);
  await page.getByRole('button', { name: /解析 JSON/ }).click();
  for (const alt of ['题干图', '选项图', '解析图'])
    await expect(page.getByAltText(alt)).toBeVisible();
});
