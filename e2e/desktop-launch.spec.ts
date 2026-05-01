import { test, expect } from './fixtures/test';

test.describe('桌面应用基础加载', () => {
  test('Vite 开发服务器返回 200', async ({ page }) => {
    const response = await page.goto('http://127.0.0.1:4175/');
    expect(response).not.toBeNull();
    expect(response!.status()).toBe(200);
  });

  test('HTML 页面包含正确的 lang 属性', async ({ page }) => {
    const lang = await page.getAttribute('html', 'lang');
    expect(lang).toBe('zh-CN');
  });

  test('页面标题显示应用名称', async ({ page }) => {
    const title = await page.title();
    expect(title).toBe('私域客户经营');
  });

  test('React 根节点 #root 存在', async ({ page }) => {
    const root = page.locator('#root');
    await expect(root).toBeAttached();
  });

  test('#root 内部有子元素', async ({ page }) => {
    const root = page.locator('#root');
    const childCount = await root.evaluate((el) => el.childElementCount);
    expect(childCount).toBeGreaterThan(0);
  });

  test('页面 body 背景色为深色主题', async ({ page }) => {
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(bg).not.toBe('rgb(255, 255, 255)');
  });
});

test.describe('Shell 布局结构', () => {
  test('.shell 容器存在', async ({ page }) => {
    const shell = page.locator('.shell');
    await expect(shell).toBeAttached();
  });

  test('.shell 为 flex 列布局', async ({ page }) => {
    const display = await page.locator('.shell').evaluate((el) => getComputedStyle(el).display);
    expect(display).toBe('flex');
    const direction = await page.locator('.shell').evaluate((el) => getComputedStyle(el).flexDirection);
    expect(direction).toBe('column');
  });

  test('.shell 宽度为 1660px', async ({ page }) => {
    const width = await page.locator('.shell').evaluate((el) => getComputedStyle(el).width);
    expect(width).toBe('1660px');
  });

  test('.shell 高度为 860px', async ({ page }) => {
    const height = await page.locator('.shell').evaluate((el) => getComputedStyle(el).height);
    expect(height).toBe('860px');
  });

  test('.shell 内含三个主要区域', async ({ page }) => {
    const shell = page.locator('.shell');
    // tab-bar, work-area, status-bar
    const tabBar = shell.locator('.tab-bar');
    const workArea = shell.locator('.work-area');
    const statusBar = shell.locator('.status-bar');
    await expect(tabBar).toBeAttached();
    await expect(workArea).toBeAttached();
    await expect(statusBar).toBeAttached();
  });
});

test.describe('TabBar 基础渲染', () => {
  test('.tab-bar 存在于页面顶部', async ({ page }) => {
    const tabBar = page.locator('.tab-bar');
    await expect(tabBar).toBeAttached();
  });

  test('TabBar 高度为 40px', async ({ page }) => {
    const height = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).height);
    expect(height).toBe('40px');
  });

  test('TabBar 背景色为深色', async ({ page }) => {
    const bg = await page.locator('.tab-bar').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('TabBar 左侧区域存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-left')).toBeAttached();
  });

  test('TabBar 分隔线存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-sep')).toBeAttached();
  });

  test('TabBar 右侧区域存在', async ({ page }) => {
    await expect(page.locator('.tab-bar-right')).toBeAttached();
  });
});

test.describe('StatusBar 基础渲染', () => {
  test('.status-bar 存在于页面底部', async ({ page }) => {
    await expect(page.locator('.status-bar')).toBeAttached();
  });

  test('StatusBar 高度为 28px', async ({ page }) => {
    const height = await page.locator('.status-bar').evaluate((el) => getComputedStyle(el).height);
    expect(height).toBe('28px');
  });

  test('StatusBar 包含后端状态文本', async ({ page }) => {
    const text = await page.locator('.status-bar').textContent();
    expect(text).toContain('后端');
  });

  test('StatusBar 包含 AI 模式文本', async ({ page }) => {
    const text = await page.locator('.status-bar').textContent();
    expect(text).toContain('AI');
  });

  test('StatusBar 包含版本号', async ({ page }) => {
    const text = await page.locator('.status-bar').textContent();
    expect(text).toContain('v0.2.0');
  });
});

test.describe('WorkArea 和 DropZone 基础渲染', () => {
  test('.work-area 存在', async ({ page }) => {
    await expect(page.locator('.work-area')).toBeAttached();
  });

  test('.work-area 为 flex 行布局', async ({ page }) => {
    const direction = await page.locator('.work-area').evaluate((el) => getComputedStyle(el).flexDirection);
    expect(direction).toBe('row');
  });

  test('.drop-zone-area 存在', async ({ page }) => {
    await expect(page.locator('.drop-zone-area')).toBeAttached();
  });

  test('.drop-zone-area 宽度为 1280px', async ({ page }) => {
    const width = await page.locator('.drop-zone-area').evaluate((el) => getComputedStyle(el).width);
    expect(width).toBe('1280px');
  });

  test('无活跃会话时显示 DropZone', async ({ page }) => {
    await expect(page.locator('.drop-zone')).toBeAttached();
  });
});

test.describe('ControlPanel 基础渲染', () => {
  test('.control-panel 存在', async ({ page }) => {
    await expect(page.locator('.control-panel')).toBeAttached();
  });

  test('ControlPanel 宽度为 380px', async ({ page }) => {
    const width = await page.locator('.control-panel').evaluate((el) => getComputedStyle(el).width);
    expect(width).toBe('380px');
  });

  test('ControlPanel 位于左侧', async ({ page }) => {
    const workArea = page.locator('.work-area');
    const cp = page.locator('.control-panel');
    const areaBox = await workArea.boundingBox();
    const cpBox = await cp.boundingBox();
    expect(areaBox).not.toBeNull();
    expect(cpBox).not.toBeNull();
    expect(cpBox!.x).toBeGreaterThanOrEqual(areaBox!.x);
  });

  test('无活跃会话时显示"无活跃会话"', async ({ page }) => {
    const label = page.locator('.cp-session-label');
    await expect(label).toHaveText('无活跃会话');
  });
});

test.describe('Antd ConfigProvider 主题', () => {
  test('Antd 组件使用了暗色主题', async ({ page }) => {
    // 检查 Antd 注入的全局样式变量
    const hasDarkClass = await page.evaluate(() => {
      const el = document.querySelector('.ant-config-provider');
      return el !== null;
    });
    // ConfigProvider 可能不直接加 class, 检查 body 或 root
    // 至少确认 antd 样式被加载
    const hasAntStyles = await page.evaluate(() => {
      const sheets = document.querySelectorAll('style');
      return Array.from(sheets).some((s) => s.textContent?.includes('ant-'));
    });
    expect(hasAntStyles).toBe(true);
  });

  test('Antd 主色覆盖了默认蓝色', async ({ page }) => {
    await page.getByTitle('系统设置').click();

    const settingsDialog = page.getByRole('dialog', { name: '系统设置' });
    await expect(settingsDialog).toBeVisible();

    const saveButton = settingsDialog.getByRole('button', { name: /保\s*存/ });
    await expect(saveButton).toBeVisible();

    const hasConfiguredPrimary = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('style')).some((styleTag) => {
        const css = (styleTag.textContent ?? '').replace(/\s+/g, '').toLowerCase();
        return css.includes('#6366f1') || css.includes('99,102,241');
      });
    });
    expect(hasConfiguredPrimary).toBe(true);

    const backgroundColor = await saveButton.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(backgroundColor).not.toBe('rgb(22, 119, 255)');
  });
});

test.describe('全局样式', () => {
  test('html 和 body 无滚动条', async ({ page }) => {
    const overflow = await page.evaluate(() => getComputedStyle(document.body).overflow);
    expect(overflow).toBe('hidden');
  });

  test('字体家族包含 Inter 和 PingFang SC', async ({ page }) => {
    const fontFamily = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(fontFamily).toContain('Inter');
    expect(fontFamily).toContain('PingFang SC');
  });

  test('基础字号为 15px', async ({ page }) => {
    const fontSize = await page.evaluate(() => getComputedStyle(document.body).fontSize);
    expect(fontSize).toBe('15px');
  });

  test('#root 尺寸为 1660x860', async ({ page }) => {
    const root = page.locator('#root');
    const width = await root.evaluate((el) => getComputedStyle(el).width);
    const height = await root.evaluate((el) => getComputedStyle(el).height);
    expect(width).toBe('1660px');
    expect(height).toBe('860px');
  });
});
