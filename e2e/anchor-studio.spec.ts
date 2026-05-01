import { test, expect } from './fixtures/test';

test.describe('Anchor Studio smoke', () => {
  test('can open Anchor Studio and render all main tabs', async ({ page }) => {
    await page.getByTitle('Anchor Studio').click();

    const settingsDialog = page.getByRole('dialog', { name: '系统设置' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.getByText('Anchor Studio', { exact: true })).toBeVisible();
    await expect(settingsDialog.getByRole('tab', { name: '📦 已安装包' })).toBeVisible();
    await expect(settingsDialog.getByRole('tab', { name: '🎬 录制工作台' })).toBeVisible();
    await expect(settingsDialog.getByRole('tab', { name: '🧱 原子库' })).toBeVisible();
    await expect(settingsDialog.getByRole('tab', { name: '📐 手动标注(legacy)' })).toBeVisible();
    await expect(settingsDialog.getByText('微信 (native_app)', { exact: true })).toBeVisible();
  });

  test('renders shared pack step editor with nested loop and wait fields', async ({ page }) => {
    await page.getByTitle('Anchor Studio').click();

    const settingsDialog = page.getByRole('dialog', { name: '系统设置' });
    await settingsDialog.getByRole('tab', { name: '🎬 录制工作台' }).click();

    const recordingPanel = settingsDialog.getByRole('tabpanel', { name: '🎬 录制工作台' });
    await expect(recordingPanel.locator('input[value="主循环"]')).toBeVisible();
    await expect(recordingPanel.getByText('循环体', { exact: true })).toBeVisible();
    await expect(recordingPanel.locator('input[value="内部变量"]')).toBeVisible();
    await expect(recordingPanel.locator('input[value="等待发送"]')).toBeVisible();
    await expect(recordingPanel.getByText('启用条件', { exact: true })).toBeVisible();
    await expect(recordingPanel.getByRole('button', { name: '添加步骤' })).toBeVisible();
    await expect(recordingPanel.getByRole('button', { name: '测试当前 Pack' })).toBeVisible();
  });

  test('renders atom scenario step editor', async ({ page }) => {
    await page.getByTitle('Anchor Studio').click();

    const settingsDialog = page.getByRole('dialog', { name: '系统设置' });
    await settingsDialog.getByRole('tab', { name: '🧱 原子库' }).click();

    const atomPanel = settingsDialog.getByRole('tabpanel', { name: '🧱 原子库' });
    await expect(atomPanel.locator('input[value="评论回复"]')).toBeVisible();
    await expect(atomPanel.locator('input[value="微信聊天窗"]')).toBeVisible();
    await expect(atomPanel.getByText('场景步骤', { exact: true })).toBeVisible();
    await expect(atomPanel.locator('input[value="场景返回"]')).toBeVisible();
  });

  test('renders atom match preview and test entry', async ({ page }) => {
    await page.getByTitle('Anchor Studio').click();

    const settingsDialog = page.getByRole('dialog', { name: '系统设置' });
    await settingsDialog.getByRole('tab', { name: '🧱 原子库' }).click();

    const atomPanel = settingsDialog.getByRole('tabpanel', { name: '🧱 原子库' });
    await expect(atomPanel.getByRole('button', { name: '预览匹配' })).toBeVisible();
    await expect(atomPanel.getByRole('button', { name: '测试 Atom' })).toBeVisible();
    await atomPanel.getByRole('button', { name: '预览匹配' }).click();
    await expect(atomPanel.getByText('score 5', { exact: true })).toBeVisible();
    await expect(atomPanel.getByText('将被自动命中', { exact: false })).toBeVisible();
  });
});
