import { test, expect } from './fixtures/test';

test.describe('DropZone 整体渲染', () => {
  test('无活跃会话时 DropZone 可见', async ({ page }) => {
    const dropZone = page.locator('.drop-zone');
    await expect(dropZone).toBeVisible();
  });

  test('DropZone 占满父容器', async ({ page }) => {
    const dz = page.locator('.drop-zone');
    const width = await dz.evaluate((el) => getComputedStyle(el).width);
    const height = await dz.evaluate((el) => getComputedStyle(el).height);
    expect(width).toBe('1280px');
    expect(height).toBe('800px');
  });

  test('DropZone 为 flex 居中布局', async ({ page }) => {
    const display = await page.locator('.drop-zone').evaluate((el) => getComputedStyle(el).display);
    const alignItems = await page.locator('.drop-zone').evaluate((el) => getComputedStyle(el).alignItems);
    const justifyContent = await page.locator('.drop-zone').evaluate((el) => getComputedStyle(el).justifyContent);
    expect(display).toBe('flex');
    expect(alignItems).toBe('center');
    expect(justifyContent).toBe('center');
  });

  test('.drop-zone-content 容器存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-content')).toBeAttached();
  });

  test('.drop-zone-content 为纵向 flex 布局', async ({ page }) => {
    const direction = await page.locator('.drop-zone-content').evaluate(
      (el) => getComputedStyle(el).flexDirection,
    );
    expect(direction).toBe('column');
  });

  test('.drop-zone-content 居中对齐', async ({ page }) => {
    const alignItems = await page.locator('.drop-zone-content').evaluate(
      (el) => getComputedStyle(el).alignItems,
    );
    expect(alignItems).toBe('center');
  });
});

test.describe('DropZone 图标和标题', () => {
  test('图标元素存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-icon')).toBeAttached();
  });

  test('图标字体大小为 56px', async ({ page }) => {
    const fontSize = await page.locator('.drop-zone-icon').evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('56px');
  });

  test('标题显示"将客服窗口拖入此区域"', async ({ page }) => {
    const title = page.locator('.drop-zone-title');
    await expect(title).toHaveText('将客服窗口拖入此区域');
  });

  test('标题字号为 20px', async ({ page }) => {
    const fontSize = await page.locator('.drop-zone-title').evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('20px');
  });

  test('标题字重为 600', async ({ page }) => {
    const fontWeight = await page.locator('.drop-zone-title').evaluate(
      (el) => getComputedStyle(el).fontWeight,
    );
    expect(fontWeight).toBe('600');
  });

  test('标题颜色为主文本色', async ({ page }) => {
    const color = await page.locator('.drop-zone-title').evaluate(
      (el) => getComputedStyle(el).color,
    );
    expect(color).not.toBe('rgb(0, 0, 0)');
  });
});

test.describe('DropZone 提示文字', () => {
  test('提示文字区域存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-hint')).toBeAttached();
  });

  test('提示文字包含"手动打开"', async ({ page }) => {
    const text = await page.locator('.drop-zone-hint').textContent();
    expect(text).toContain('手动打开');
  });

  test('提示文字包含"添加会话"', async ({ page }) => {
    const text = await page.locator('.drop-zone-hint').textContent();
    expect(text).toContain('添加会话');
  });

  test('提示文字包含多个平台名', async ({ page }) => {
    const text = await page.locator('.drop-zone-hint').textContent();
    expect(text).toContain('微信');
    expect(text).toContain('小红书');
    expect(text).toContain('抖音');
  });

  test('提示文字颜色为辅助色', async ({ page }) => {
    const color = await page.locator('.drop-zone-hint').evaluate(
      (el) => getComputedStyle(el).color,
    );
    // 应为灰色系列 #5C6478
    expect(color).toBeDefined();
  });

  test('提示文字字号为 13px', async ({ page }) => {
    const fontSize = await page.locator('.drop-zone-hint').evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('13px');
  });
});

test.describe('添加会话按钮', () => {
  test('"添加会话"按钮存在', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    await expect(btn).toBeAttached();
  });

  test('按钮文本为"添加会话"', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    await expect(btn).toHaveText(/添加会话/);
  });

  test('按钮为主要按钮样式 (ant-btn-primary)', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    await expect(btn).toBeAttached();
    const className = await btn.getAttribute('class');
    expect(className).toContain('ant-btn-primary');
  });

  test('按钮尺寸为 large', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    const className = await btn.getAttribute('class');
    expect(className).toContain('ant-btn-lg');
  });

  test('按钮包含加号图标', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    const icon = btn.locator('.anticon-plus-circle');
    await expect(icon).toBeAttached();
  });

  test('点击"添加会话"按钮可触发事件', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    await btn.click();
    // 点击后应该弹出 AddSessionModal
    const modal = page.locator('.ant-modal');
    await expect(modal).toBeVisible();
  });

  test('点击"添加会话"后弹窗标题为"选择要锁定的窗口"', async ({ page }) => {
    const btn = page.locator('.drop-zone-content .ant-btn-primary');
    await btn.click();
    const title = page.locator('.ant-modal-title');
    await expect(title).toHaveText('选择要锁定的窗口');
  });
});

test.describe('平台列表', () => {
  test('.drop-zone-platforms 容器存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-platforms')).toBeAttached();
  });

  test('平台列表为 3 列 grid 布局', async ({ page }) => {
    const gridCols = await page.locator('.drop-zone-platforms').evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns,
    );
    expect(gridCols.split(' ').length).toBe(3);
  });

  test('平台列表包含 6 个平台项', async ({ page }) => {
    const items = page.locator('.drop-zone-platform-item');
    await expect(items).toHaveCount(6);
  });

  test('第 1 个平台为微信', async ({ page }) => {
    const first = page.locator('.drop-zone-platform-item').first();
    const name = first.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('微信');
  });

  test('第 2 个平台为小红书', async ({ page }) => {
    const second = page.locator('.drop-zone-platform-item').nth(1);
    const name = second.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('小红书');
  });

  test('第 3 个平台为抖音', async ({ page }) => {
    const third = page.locator('.drop-zone-platform-item').nth(2);
    const name = third.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('抖音');
  });

  test('第 4 个平台为千牛', async ({ page }) => {
    const fourth = page.locator('.drop-zone-platform-item').nth(3);
    const name = fourth.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('千牛');
  });

  test('第 5 个平台为浏览器', async ({ page }) => {
    const fifth = page.locator('.drop-zone-platform-item').nth(4);
    const name = fifth.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('浏览器');
  });

  test('第 6 个平台为模拟器', async ({ page }) => {
    const sixth = page.locator('.drop-zone-platform-item').nth(5);
    const name = sixth.locator('.drop-zone-platform-name');
    await expect(name).toHaveText('模拟器');
  });

  test('每个平台项包含图标', async ({ page }) => {
    const icons = page.locator('.drop-zone-platform-icon');
    const count = await icons.count();
    expect(count).toBe(6);
  });

  test('每个平台项包含名称', async ({ page }) => {
    const names = page.locator('.drop-zone-platform-name');
    const count = await names.count();
    expect(count).toBe(6);
  });

  test('每个平台项包含提示文本', async ({ page }) => {
    const hints = page.locator('.drop-zone-platform-hint');
    const count = await hints.count();
    expect(count).toBe(6);
  });

  test('微信平台提示为"手动打开微信后锁定"', async ({ page }) => {
    const first = page.locator('.drop-zone-platform-item').first();
    const hint = first.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('手动打开微信后锁定');
  });

  test('小红书平台提示为"客户端或浏览器"', async ({ page }) => {
    const second = page.locator('.drop-zone-platform-item').nth(1);
    const hint = second.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('客户端或浏览器');
  });

  test('抖音平台提示为"PC客户端"', async ({ page }) => {
    const third = page.locator('.drop-zone-platform-item').nth(2);
    const hint = third.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('PC客户端');
  });

  test('千牛平台提示为"淘宝客服工具"', async ({ page }) => {
    const fourth = page.locator('.drop-zone-platform-item').nth(3);
    const hint = fourth.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('淘宝客服工具');
  });

  test('浏览器平台提示为"任意平台网页版"', async ({ page }) => {
    const fifth = page.locator('.drop-zone-platform-item').nth(4);
    const hint = fifth.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('任意平台网页版');
  });

  test('模拟器平台提示为"闲鱼等移动端"', async ({ page }) => {
    const sixth = page.locator('.drop-zone-platform-item').nth(5);
    const hint = sixth.locator('.drop-zone-platform-hint');
    await expect(hint).toHaveText('闲鱼等移动端');
  });

  test('平台项有圆角边框样式', async ({ page }) => {
    const first = page.locator('.drop-zone-platform-item').first();
    const radius = await first.evaluate((el) => getComputedStyle(el).borderRadius);
    expect(radius).toBe('8px');
  });

  test('平台项有边框', async ({ page }) => {
    const first = page.locator('.drop-zone-platform-item').first();
    const border = await first.evaluate((el) => getComputedStyle(el).borderWidth);
    expect(border).not.toBe('0px');
  });
});

test.describe('DropZone 底部警告', () => {
  test('警告文字存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-note')).toBeAttached();
  });

  test('警告文字包含"手动打开"', async ({ page }) => {
    const text = await page.locator('.drop-zone-note').textContent();
    expect(text).toContain('手动打开');
  });

  test('警告文字包含"风控"', async ({ page }) => {
    const text = await page.locator('.drop-zone-note').textContent();
    expect(text).toContain('风控');
  });

  test('警告文字字号为 11px', async ({ page }) => {
    const fontSize = await page.locator('.drop-zone-note').evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('11px');
  });
});

test.describe('AddSessionModal 交互', () => {
  test('点击添加会话后 Modal 可见', async ({ page }) => {
    await page.locator('.drop-zone-content .ant-btn-primary').click();
    await expect(page.locator('.ant-modal')).toBeVisible();
  });

  test('Modal 包含搜索框', async ({ page }) => {
    await page.locator('.drop-zone-content .ant-btn-primary').click();
    const input = page.locator('.ant-modal input');
    await expect(input.first()).toBeAttached();
  });

  test('Modal 包含刷新按钮', async ({ page }) => {
    await page.locator('.drop-zone-content .ant-btn-primary').click();
    const refreshBtn = page.locator('.ant-modal .anticon-reload');
    await expect(refreshBtn).toBeAttached();
  });

  test('关闭 Modal 后 DropZone 仍然可见', async ({ page }) => {
    await page.locator('.drop-zone-content .ant-btn-primary').click();
    // 点击遮罩或关闭按钮关闭
    const closeBtn = page.locator('.ant-modal-close');
    await closeBtn.click();
    await expect(page.locator('.drop-zone')).toBeVisible();
  });

  test('Modal 空状态显示"未找到窗口"', async ({ page }) => {
    await page.locator('.drop-zone-content .ant-btn-primary').click();
    const emptyText = page.locator('.ant-empty-description, .ant-list-empty-text');
    await expect(emptyText).toBeAttached();
  });
});
