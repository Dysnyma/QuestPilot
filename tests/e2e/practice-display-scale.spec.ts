import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness } from './helpers/tauri-mock';

const timestamp = '2026-11-29T00:00:00.000Z';
const bank = {
  id: 1,
  name: '缩放测试卷',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const base = { bankId: 1, analysis: null, createdAt: timestamp, updatedAt: timestamp };
const questions = [
  {
    ...base,
    id: 1,
    type: 'single',
    content: '将缺失值统一填为 “Unknown” 时，应先检查变量 $x_1$ 的什么性质？',
    code: 'label = "Unknown"\nmissing_count = 12\nprint(label, missing_count)',
    options: [
      { id: 'A', text: '检查缺失比例及其分布，并区分缺失值与独立类别。' },
      { id: 'B', text: '假定所有记录都来自同一类别，并直接使用替换后的结果。' },
    ],
    answer: 'A',
  },
  {
    ...base,
    id: 2,
    type: 'multiple',
    content: '哪些统计量适合描述数值属性？',
    options: [
      { id: 'A', text: '中位数' },
      { id: 'B', text: '四分位距' },
    ],
    answer: 'A|B',
  },
  {
    ...base,
    id: 3,
    type: 'boolean',
    content: '相关关系可以直接证明因果关系。',
    options: null,
    answer: '错误',
  },
];

test.use({ deviceScaleFactor: 1.75, viewport: { width: 1440, height: 820 } });

for (const theme of ['light', 'dark'] as const) {
  test(
    'paper remains readable and navigable at 175% pixels in ' + theme,
    async ({ page }, testInfo) => {
      await injectTauriSmokeHarness(page, {
        settings_get_theme: theme,
        question_bank_get_all: [bank],
        question_get_by_bank_id: {
          data: questions,
          total: questions.length,
          page: 1,
          pageSize: 100,
          totalPages: 1,
        },
      });
      await page.goto('/#/practice');
      await page.getByRole('button', { name: /^逐题反馈/ }).click();
      await page.getByRole('button', { name: '开始练习' }).click();
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1.75);
      const toolbar = page.getByLabel('试卷工具条');
      const pane = page.getByRole('region', { name: '整卷题目' });
      const navigator = page.getByRole('complementary', { name: '答题卡' });
      const first = pane.getByRole('article').first();
      const stem = first.locator('.practice-stem');
      const option = first.getByRole('radio').first();
      await expect(stem).toHaveCSS('font-size', '17px');
      await expect(first.locator('.practice-choice').first()).toHaveCSS('font-size', '16px');
      await expect(stem.locator('.katex')).toBeVisible();
      await expect(stem.locator('pre')).toContainText('missing_count = 12');
      await option.check();
      await first.getByRole('button', { name: '标记第 1 题待回看' }).click();
      await expect(navigator.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
      await expect(
        navigator.getByRole('button', { name: '跳到第 1 题，正确，已标记' }),
      ).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('paper-100.png'), animations: 'disabled' });
      const toolbarBefore = await toolbar.boundingBox();
      const navigatorBefore = await navigator.boundingBox();

      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '放大试卷' }).click();
      await expect(page.getByRole('button', { name: /当前 130%/ })).toBeVisible();
      expect(await toolbar.boundingBox()).toEqual(toolbarBefore);
      expect(await navigator.boundingBox()).toEqual(navigatorBefore);
      await expect
        .poll(() => pane.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      await navigator.getByRole('button', { name: /跳到第 1 题/ }).click();
      await expect(first).toBeFocused();
      await expect(option).toBeChecked();
      await page.screenshot({ path: testInfo.outputPath('paper-130.png'), animations: 'disabled' });

      await page.setViewportSize({ width: 1008, height: 760 });
      for (let i = 0; i < 2; i++) await page.getByRole('button', { name: '放大试卷' }).click();
      await expect(page.getByRole('button', { name: /当前 150%/ })).toBeVisible();
      const expectedBackground = theme === 'dark' ? 'rgb(17, 24, 39)' : 'rgb(243, 247, 252)';
      for (const layer of ['html', 'body', '#root']) {
        await expect(page.locator(layer)).toHaveCSS('background-color', expectedBackground);
        await expect(page.locator(layer)).toHaveCSS('overflow', 'hidden');
      }
      const shell = page.locator('#root > div').first();
      await expect(shell).toHaveCSS('border-radius', '0px');
      expect(await shell.boundingBox()).toEqual({ x: 0, y: 0, width: 1008, height: 760 });
      expect(
        await page.evaluate(() => {
          window.scrollTo(0, 10000);
          return { scrollY: window.scrollY, outerHeight: document.documentElement.scrollHeight };
        }),
      ).toEqual({ scrollY: 0, outerHeight: 760 });
      await expect(navigator).toBeHidden();
      await page.getByRole('button', { name: '题号', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: '答题卡' });
      await drawer.getByRole('button', { name: '未答 2', exact: true }).click();
      await drawer.getByRole('button', { name: /跳到第 2 题/ }).click();
      await expect(drawer).toBeHidden();
      await expect(pane.getByRole('article').nth(1)).toBeFocused();
      await expect
        .poll(() => pane.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    },
  );
}
