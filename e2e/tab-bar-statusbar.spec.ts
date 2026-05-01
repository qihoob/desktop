import { test, expect } from './fixtures/test';

test.describe('TabBar 整体结构', () => {
  test('.tab-bar 存在', async ({ page }) => {
    await expect(page.locator('.tab-bar')).toBeAttached();
  });

  test('TabBar 高度为 40px', async ({ page }) => {
    const height = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).height);
    expect(height).toBe('40px');
  });

  test('TabBar 为 flex 行布局', async ({ page }) => {
    const display = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).display);
    const direction = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).flexDirection);
    expect(display).toBe('flex');
    expect(direction).toBe('row');
  });

  test('TabBar 背景色为 #22252C', async ({ page }) => {
    const bg = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe('rgb(34, 37, 44)');
  });

  test('TabBar 底部有边框线', async ({ page }) => {
    const borderBottom = await page.locator('.tab-bar').evaluate(
      (el) => getComputedStyle(el).borderBottomWidth,
    );
    expect(borderBottom).not.toBe('0px');
  });

  test('.tab-bar-left 存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-left')).toBeAttached();
  });

  test('.tab-bar-sep 分隔线存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-sep')).toBeAttached();
  });

  test('.tab-bar-right 存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-right')).toBeAttached();
  });

  test('.tab-bar-right 背景色为 #1E2028', async ({ page }) => {
    const bg = await page.locator('.tab-bar-right').evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(bg).toBe('rgb(30, 32, 40)');
  });
});

test.describe('TabBar 添加会话按钮', () => {
  test('.tab-add-btn 存在', async ({ page }) => {
    await expect(page.locator('.tab-add-btn')).toBeAttached();
  });

  test('添加按钮 title 为"添加会话"', async ({ page }) => {
    const title = await page.locator('.tab-add-btn').getAttribute('title');
    expect(title).toBe('添加会话');
  });

  test('添加按钮包含加号图标', async ({ page }) => {
    const icon = page.locator('.tab-add-btn .anticon-plus');
    await expect(icon).toBeAttached();
  });

  test('点击添加按钮弹出 Modal', async ({ page }) => {
    await page.locator('.tab-add-btn').click();
    await expect(page.locator('.ant-modal')).toBeVisible();
  });

  test('点击添加按钮后 Modal 标题为"选择要锁定的窗口"', async ({ page }) => {
    await page.locator('.tab-add-btn').click();
    const title = page.locator('.ant-modal-title');
    await expect(title).toHaveText('选择要锁定的窗口');
  });
});

test.describe('TabBar 工具标签页', () => {
  test('包含"通讯录"工具标签', async ({ page }) => {
    const toolTabs = page.locator('.tool-tab');
    await expect(toolTabs.first()).toBeAttached();
    const text = await toolTabs.first().textContent();
    expect(text).toContain('通讯录');
  });

  test('包含"数据"工具标签', async ({ page }) => {
    const toolTabs = page.locator('.tool-tab');
    const text = await toolTabs.nth(1).textContent();
    expect(text).toContain('数据');
  });

  test('工具标签数量为 2', async ({ page }) => {
    const count = await page.locator('.tool-tab').count();
    expect(count).toBe(2);
  });

  test('通讯录标签可点击', async ({ page }) => {
    const tab = page.locator('.tool-tab').first();
    await tab.click();
    // 点击后应激活通讯录视图
    await expect(page.locator('.contact-book-page')).toBeAttached();
  });

  test('点击通讯录标签后 DropZone 隐藏', async ({ page }) => {
    const tab = page.locator('.tool-tab').first();
    await tab.click();
    await expect(page.locator('.drop-zone')).not.toBeAttached();
  });

  test('点击通讯录后标签有 active 样式', async ({ page }) => {
    const tab = page.locator('.tool-tab').first();
    await tab.click();
    await expect(tab).toHaveClass(/active/);
  });

  test('通讯录标签包含 emoji 图标', async ({ page }) => {
    const text = await page.locator('.tool-tab').first().textContent();
    expect(text).toContain('📒');
  });

  test('数据标签包含 emoji 图标', async ({ page }) => {
    const text = await page.locator('.tool-tab').nth(1).textContent();
    expect(text).toContain('📊');
  });

  test('工具标签有 role="tab" 属性', async ({ page }) => {
    const tabs = page.locator('.tool-tab');
    const firstRole = await tabs.first().getAttribute('role');
    const secondRole = await tabs.nth(1).getAttribute('role');
    expect(firstRole).toBe('tab');
    expect(secondRole).toBe('tab');
  });

  test('工具标签支持键盘 Enter 操作', async ({ page }) => {
    const tab = page.locator('.tool-tab').first();
    await tab.focus();
    await tab.press('Enter');
    await expect(page.locator('.contact-book-page')).toBeAttached();
  });

  test('工具标签支持键盘 Space 操作', async ({ page }) => {
    // 先刷新页面回到初始状态
    await page.reload();
    await page.waitForLoadState('networkidle');
    const tab = page.locator('.tool-tab').first();
    await tab.focus();
    await tab.press('Space');
    await expect(page.locator('.contact-book-page')).toBeAttached();
  });
});

test.describe('TabBar 右侧操作按钮', () => {
  test('.tab-bar-right-actions 存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-right-actions')).toBeAttached();
  });

  test('包含 4 个操作按钮', async ({ page }) => {
    const btns = page.locator('.tab-bar-right-actions .tab-icon-btn');
    await expect(btns).toHaveCount(4);
  });

  test('设置按钮存在且 title 为"系统设置"', async ({ page }) => {
    const settingsBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').first();
    const title = await settingsBtn.getAttribute('title');
    expect(title).toBe('系统设置');
  });

  test('设置按钮包含 SettingOutlined 图标', async ({ page }) => {
    const settingsBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').first();
    const icon = settingsBtn.locator('.anticon-setting');
    await expect(icon).toBeAttached();
  });

  test('Anchor Studio 按钮存在且 title 为"Anchor Studio"', async ({ page }) => {
    const asBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').nth(1);
    const title = await asBtn.getAttribute('title');
    expect(title).toBe('Anchor Studio');
  });

  test('Anchor Studio 按钮包含 ToolOutlined 图标', async ({ page }) => {
    const asBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').nth(1);
    const icon = asBtn.locator('.anticon-tool');
    await expect(icon).toBeAttached();
  });

  test('最小化按钮存在且 title 为"最小化"', async ({ page }) => {
    const minBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').nth(2);
    const title = await minBtn.getAttribute('title');
    expect(title).toBe('最小化');
  });

  test('最小化按钮包含 MinusOutlined 图标', async ({ page }) => {
    const minBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').nth(2);
    const icon = minBtn.locator('.anticon-minus');
    await expect(icon).toBeAttached();
  });

  test('关闭按钮存在且 title 为"关闭"', async ({ page }) => {
    const closeBtn = page.locator('.tab-bar-right-actions .tab-close-btn');
    const title = await closeBtn.getAttribute('title');
    expect(title).toBe('关闭');
  });

  test('关闭按钮包含 CloseOutlined 图标', async ({ page }) => {
    const closeBtn = page.locator('.tab-bar-right-actions .tab-close-btn');
    const icon = closeBtn.locator('.anticon-close');
    await expect(icon).toBeAttached();
  });

  test('关闭按钮有 tab-close-btn 类', async ({ page }) => {
    const closeBtn = page.locator('.tab-bar-right-actions .tab-close-btn');
    await expect(closeBtn).toBeAttached();
  });

  test('操作按钮尺寸为 26x26', async ({ page }) => {
    const btn = page.locator('.tab-icon-btn').first();
    const width = await btn.evaluate((el) => getComputedStyle(el).width);
    const height = await btn.evaluate((el) => getComputedStyle(el).height);
    expect(width).toBe('26px');
    expect(height).toBe('26px');
  });
});

test.describe('TabBar 设置按钮交互', () => {
  test('点击设置按钮弹出设置 Modal', async ({ page }) => {
    const settingsBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').first();
    await settingsBtn.click();
    await expect(page.locator('.ant-modal')).toBeVisible();
  });

  test('设置 Modal 标题为"系统设置"', async ({ page }) => {
    const settingsBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').first();
    await settingsBtn.click();
    const title = page.locator('.ant-modal-title');
    await expect(title).toHaveText('系统设置');
  });
});

test.describe('StatusBar 整体结构', () => {
  test('.status-bar 存在', async ({ page }) => {
    await expect(page.locator('.status-bar')).toBeAttached();
  });

  test('StatusBar 高度为 20px', async ({ page }) => {
    const height = await page.locator('.status-bar').evaluate((el) => getComputedStyle(el).height);
    expect(height).toBe('20px');
  });

  test('StatusBar 为 flex 行布局', async ({ page }) => {
    const display = await page.locator('.status-bar').evaluate((el) => getComputedStyle(el).display);
    expect(display).toBe('flex');
  });

  test('StatusBar 垂直居中', async ({ page }) => {
    const alignItems = await page.locator('.status-bar').evaluate(
      (el) => getComputedStyle(el).alignItems,
    );
    expect(alignItems).toBe('center');
  });

  test('StatusBar 有顶部边框', async ({ page }) => {
    const borderTop = await page.locator('.status-bar').evaluate(
      (el) => getComputedStyle(el).borderTopWidth,
    );
    expect(borderTop).not.toBe('0px');
  });

  test('.status-segment 元素存在', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const count = await segments.count();
    expect(count).toBeGreaterThanOrEqual(3);
  });

  test('.status-divider 分隔符存在', async ({ page }) => {
    const dividers = page.locator('.status-divider');
    const count = await dividers.count();
    expect(count).toBeGreaterThanOrEqual(1);
  });
});

test.describe('StatusBar 后端状态', () => {
  test('显示后端连接状态', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const firstText = await segments.first().textContent();
    expect(firstText).toContain('后端');
  });

  test('初始状态后端显示"断连"（红色）', async ({ page }) => {
    const firstSegment = page.locator('.status-segment').first();
    const text = await firstSegment.textContent();
    expect(text).toContain('断连');
    const color = await firstSegment.evaluate((el) => getComputedStyle(el).color);
    // 红色 rgb(239, 68, 68)
    expect(color).toContain('rgb');
  });

  test('后端状态指示器颜色为红色（断连状态）', async ({ page }) => {
    const firstSegment = page.locator('.status-segment').first();
    const color = await firstSegment.evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe('rgb(239, 68, 68)');
  });
});

test.describe('StatusBar AI 模式显示', () => {
  test('显示 AI 模式信息', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const secondText = await segments.nth(1).textContent();
    expect(secondText).toContain('AI');
  });

  test('默认 AI 模式显示"半自动"', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const text = await segments.nth(1).textContent();
    expect(text).toContain('半自动');
  });

  test('AI 模式显示对应图标', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const text = await segments.nth(1).textContent();
    // semi 模式对应 🔘 图标
    expect(text).toContain('🔘');
  });
});

test.describe('StatusBar 任务计数', () => {
  test('显示待处理任务数', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const text = await segments.nth(2).textContent();
    expect(text).toContain('任务');
  });

  test('初始状态任务数为 0', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const text = await segments.nth(2).textContent();
    expect(text).toContain('0');
  });

  test('任务数前有雷达图标', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const text = await segments.nth(2).textContent();
    expect(text).toContain('📡');
  });
});

test.describe('StatusBar 版本号', () => {
  test('显示版本号', async ({ page }) => {
    const segments = page.locator('.status-segment');
    const lastSegment = segments.last();
    const text = await lastSegment.textContent();
    expect(text).toContain('v0.2.0');
  });

  test('版本号位于最右侧', async ({ page }) => {
    const bar = page.locator('.status-bar');
    const segments = bar.locator('.status-segment');
    const lastSegment = segments.last();
    const barBox = await bar.boundingBox();
    const segBox = await lastSegment.boundingBox();
    expect(barBox).not.toBeNull();
    expect(segBox).not.toBeNull();
    // 版本号应靠近右侧
    expect(segBox!.x + segBox!.width).toBeGreaterThan(barBox!.x + barBox!.width - 100);
  });
});

test.describe('StatusBar 活跃会话', () => {
  test('无活跃会话时不显示会话标签', async ({ page }) => {
    const text = await page.locator('.status-bar').textContent();
    // 不应包含鼠标图标，因为没有活跃会话
    expect(text).not.toContain('🖱️');
  });

  test('status-segment 字号为 11px', async ({ page }) => {
    const fontSize = await page.locator('.status-segment').first().evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('11px');
  });

  test('status-divider 分隔符为竖线字符', async ({ page }) => {
    const divider = page.locator('.status-divider').first();
    const text = await divider.textContent();
    expect(text).toContain('│');
  });
});

test.describe('TabBar 无会话时的状态', () => {
  test('无会话标签时不显示 .session-tab', async ({ page }) => {
    const tabs = page.locator('.session-tab');
    const count = await tabs.count();
    expect(count).toBe(0);
  });

  test('.tab-bar-left 内只有添加按钮', async ({ page }) => {
    const left = page.locator('.tab-bar-left');
    const children = await left.evaluate((el) => el.childElementCount);
    expect(children).toBe(1);
  });
});
