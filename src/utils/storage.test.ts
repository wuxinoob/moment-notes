import { describe, it, expect, beforeEach } from 'vitest';
import { getToolkitCtx, initStorage, setToolkitCtx } from './storage';

describe('storage Toolkit 上下文隔离', () => {
  beforeEach(() => {
    setToolkitCtx(null);
    (globalThis as any).window = {};
  });

  it('不读取也不写入全局 window.__TOOLKIT_CTX__，防止多插件相互覆盖', async () => {
    const momentCtx = {
      id: 'custom.moment-notes',
      storage: {
        keys: async () => [],
        get: async () => null
      }
    };
    const otherPluginCtx = { id: 'devtoys' };

    setToolkitCtx(momentCtx);
    (globalThis as any).window.__TOOLKIT_CTX__ = otherPluginCtx;

    expect(getToolkitCtx()).toBe(momentCtx);

    await initStorage(momentCtx);
    expect(getToolkitCtx()).toBe(momentCtx);
    expect((globalThis as any).window.__TOOLKIT_CTX__).toBe(otherPluginCtx);

    setToolkitCtx(null);
    expect(getToolkitCtx()).toBeNull();
    expect((globalThis as any).window.__TOOLKIT_CTX__).toBe(otherPluginCtx);
  });
});
