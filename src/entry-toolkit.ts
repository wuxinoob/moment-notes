import { createApp, type App as VueApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import DetachedNoteWindow from './views/DetachedNoteWindow.vue';
import ToolkitSettingsView from './views/ToolkitSettingsView.vue';
import './styles/main.scss';
import { initTooltip } from './utils/tooltip';
import { getToolkitCtx, initStorage, setToolkitCtx, storage } from './utils/storage';
import { bindToolkitI18n, tNote } from './utils/i18n';

export const manifest = {
  id: 'custom.moment-notes',
  name: '拾光便签',
  nameKey: 'plugin.name',
  version: '2.2.0',
  api: 14,
  entry: 'main.js',
  description: '基于 WebDAV 同步的高颜值便签插件，支持独立置顶悬浮窗与跨窗口双向同步',
  contributes: {
    views: [
      { id: 'main', slot: 'tool', title: '拾光便签', titleKey: 'view.main.title', icon: 'lucide:sticky-note' }
    ],
    hotkeys: [
      { key: 'ctrl+alt+n', action: 'open' }
    ]
  },
  i18n: {
    defaultLocale: 'zh-CN',
    messages: {
      'zh-CN': {
        'plugin.name': '拾光便签',
        'view.main.title': '拾光便签'
      },
      'en-US': {
        'plugin.name': 'Moment Notes',
        'view.main.title': 'Moment Notes'
      }
    }
  },
  permissions: [
    'rpc:storage',
    'rpc:bus',
    'win:manage',
    'rpc:fs',
    'rpc:clipboard',
    'rpc:dialog',
    'rpc:i18n',
    'rpc:hotkey',
    'rpc:host'
  ]
};

let activeVueApp: VueApp | null = null;
let isMainWindowVisible = false;
let unsubMainI18n: (() => void) | null = null;
const openedDetachedLabels = new Set<string>();

const MEMORY_DESTROY_KEY = 'moment_notes_memory_destroy_on_hide';
let memoryDestroyOnHide = storage.getItem(MEMORY_DESTROY_KEY) === 'true';

function isMemoryDestroyEnabled(): boolean {
  const persisted = storage.getItem(MEMORY_DESTROY_KEY);
  if (persisted !== null) {
    memoryDestroyOnHide = persisted === 'true';
  }
  return memoryDestroyOnHide;
}

function debugLog(ctx: any, text: string) {
  (ctx?.rpc || ctx?.request)?.('host', 'write_debug_log', { content: `[moment-notes] ${text}` })?.catch?.(() => {});
}

async function closeManagedWindows(ctx: any) {
  if (!ctx?.windows) return;
  const targets = ['plugin-moment-notes-main', ...openedDetachedLabels];
  for (const label of targets) {
    try {
      const exists = await ctx.windows.exists?.(label);
      if (exists) {
        await ctx.windows.control(label, 'close');
      }
    } catch (_) {
      // ignore window cleanup errors
    }
  }
  openedDetachedLabels.clear();
  isMainWindowVisible = false;
}

/**
 * 打开或创建主悬浮窗 (若窗口已被销毁则重新创建并渲染)
 */
async function openMainWindow(ctx: any) {
  if (!ctx?.windows) return;
  const label = 'plugin-moment-notes-main';
  try {
    const exists = await ctx.windows.exists?.(label);
    if (!exists) {
      const url = `pluginwin.html?plugin=${encodeURIComponent(
        ctx.id || 'custom.moment-notes'
      )}&label=${encodeURIComponent(label)}`;

      await ctx.windows.create(label, {
        url,
        title: tNote('拾光便签', 'Moment Notes'),
        width: 1020,
        height: 720,
        center: true,
        decorations: false,
        transparent: true,
        shadow: false,
        skipTaskbar: true,
        resizable: true,
        visible: false
      });
    }

    await ctx.windows.control(label, 'raise', true);
    isMainWindowVisible = true;
    ctx.log?.info?.('Notes floating window summoned');
  } catch (err) {
    debugLog(ctx, `Failed to open main floating window: ${err}`);
    ctx.log?.error?.(`Failed to open main floating window: ${err}`);
  }
}

/**
 * 切换主悬浮窗的显隐状态 (快捷键呼出/收起)
 */
async function toggleMainWindow(ctx: any) {
  if (!ctx?.windows) return;
  const label = 'plugin-moment-notes-main';
  try {
    const exists = await ctx.windows.exists?.(label);
    if (!exists) {
      await openMainWindow(ctx);
      return;
    }

    if (isMainWindowVisible) {
      if (isMemoryDestroyEnabled()) {
        await ctx.windows.control(label, 'close');
        isMainWindowVisible = false;
        ctx.log?.info?.('Notes floating window destroyed via hotkey (memory saving)');
      } else {
        await ctx.windows.control(label, 'hide');
        isMainWindowVisible = false;
        ctx.log?.info?.('Notes floating window hidden via hotkey');
      }
    } else {
      await ctx.windows.control(label, 'raise', true);
      isMainWindowVisible = true;
      ctx.log?.info?.('Notes floating window raised via hotkey');
    }
  } catch (err) {
    ctx.log?.error?.(`Failed to toggle main window: ${err}`);
    isMainWindowVisible = false;
    await openMainWindow(ctx);
  }
}

async function openDetachedWindow(ctx: any, noteId: string, title?: string) {
  if (!ctx?.windows) return;
  const label = `plugin-moment-notes-note-${noteId}`;
  try {
    const exists = await ctx.windows.exists?.(label);
    if (exists) {
      await ctx.windows.control(label, 'raise', true);
      return;
    }

    const url = `pluginwin.html?plugin=${encodeURIComponent(
      ctx.id || 'custom.moment-notes'
    )}&label=${encodeURIComponent(label)}&view=detached-note&noteId=${encodeURIComponent(noteId)}`;

    await ctx.windows.create(label, {
      url,
      title: title || tNote('拾光便签', 'Moment Notes'),
      width: 520,
      height: 640,
      center: true,
      decorations: false,
      transparent: true,
      shadow: false,
      alwaysOnTop: true,
      resizable: true,
      visible: false
    });
    openedDetachedLabels.add(label);
    await ctx.windows.control(label, 'raise', true);
    ctx.log?.info?.(`Detached note window created for ${noteId}`);
  } catch (err) {
    debugLog(ctx, `Failed to open detached note window: ${err}`);
    ctx.log?.error?.(`Failed to open detached note window: ${err}`);
  }
}

export default {
  manifest,

  async activate(ctx: any) {
    setToolkitCtx(ctx);
    await initStorage(ctx);
    memoryDestroyOnHide = storage.getItem(MEMORY_DESTROY_KEY) === 'true';
    unsubMainI18n = await bindToolkitI18n(ctx);

    // 监听全局快捷键：await 确保激活完成前已完成事件订阅
    const handleHotkeySummon = () => {
      ctx.log?.info?.('Summon hotkey triggered');
      toggleMainWindow(ctx);
      ctx.bus?.publish?.('moment-notes:sync-check', { timestamp: Date.now() })?.catch?.(() => {});
    };
    await ctx.onHotkey?.('open', handleHotkeySummon);
    await ctx.onHotkey?.('quick-note', handleHotkeySummon);

    // 监听来自子窗口的窗口开辟与通信请求
    await ctx.bus?.subscribe?.('moment-notes:open-window', (env: any) => {
      const payload = env?.p ?? env?.payload ?? env;
      const { type, noteId, title } = payload || {};
      if (type === 'main') {
        void openMainWindow(ctx);
      } else if (type === 'detached' && noteId) {
        void openDetachedWindow(ctx, noteId, title);
      }
    });

    // 监听来自子窗口的关闭请求
    await ctx.bus?.subscribe?.('moment-notes:close-window', async (env: any) => {
      const payload = env?.p ?? env?.payload ?? env;
      const targetLabel = payload?.label;
      if (targetLabel && ctx?.windows) {
        try {
          await ctx.windows.control(targetLabel, 'close');
          openedDetachedLabels.delete(targetLabel);
          ctx.log?.info?.(`Closed window ${targetLabel} via bus control`);
          if (targetLabel === 'plugin-moment-notes-main') {
            isMainWindowVisible = false;
          }
        } catch (err) {
          ctx.log?.warn?.(`Failed to close window ${targetLabel}: ${err}`);
        }
      }
    });

    // 监听来自子窗口的窗口控制指令
    await ctx.bus?.subscribe?.('moment-notes:control-window', async (env: any) => {
      const payload = env?.p ?? env?.payload ?? env;
      const { label, op, value } = payload || {};
      if (label && op && ctx?.windows) {
        try {
          if (label === 'plugin-moment-notes-main' && op === 'hide') {
            if (isMemoryDestroyEnabled()) {
              await ctx.windows.control(label, 'close');
              isMainWindowVisible = false;
              ctx.log?.info?.(`Window ${label} closed on hide to optimize memory`);
              return;
            }
            await ctx.windows.control(label, 'hide');
            isMainWindowVisible = false;
            return;
          }

          await ctx.windows.control(label, op, value);
          if (label === 'plugin-moment-notes-main') {
            if (op === 'show' || op === 'raise') {
              isMainWindowVisible = true;
            }
          }
        } catch (err) {
          ctx.log?.warn?.(`Failed to control window ${label} (${op}): ${err}`);
        }
      }
    });

    // 监听配置变更事件
    await ctx.bus?.subscribe?.('moment-notes:config-changed', (env: any) => {
      const payload = env?.p ?? env?.payload ?? env;
      if (payload?.key === MEMORY_DESTROY_KEY) {
        memoryDestroyOnHide = Boolean(payload.value);
        storage.setItem(MEMORY_DESTROY_KEY, String(memoryDestroyOnHide));
        ctx.log?.info?.(`[Toolkit] Memory destroy on hide setting updated: ${memoryDestroyOnHide}`);
      }
    });

    await ctx.windows?.onCloseRequested?.(async () => {
      await closeManagedWindows(ctx);
    });

    // 挂载主窗口二级工具页：仅使用宿主 .tb-* 原生类与 Token
    ctx.registerView('main', (root: HTMLElement) => {
      if (activeVueApp) {
        activeVueApp.unmount();
        activeVueApp = null;
      }
      root.innerHTML = '';
      const container = document.createElement('div');
      container.className = 'moment-notes-plugin-root';
      container.style.width = '100%';
      container.style.height = '100%';
      container.style.overflowY = 'auto';
      root.appendChild(container);

      const app = createApp(ToolkitSettingsView, { ctx });
      app.mount(container);
      activeVueApp = app;
    });
  },

  async deactivate(ctx?: any) {
    try {
      unsubMainI18n?.();
    } catch (_) {
      // ignore window cleanup errors
    }
    unsubMainI18n = null;

    if (activeVueApp) {
      activeVueApp.unmount();
      activeVueApp = null;
    }
    await closeManagedWindows(ctx || getToolkitCtx());
    setToolkitCtx(null);
  }
};

/**
 * 供 Toolkit pluginwin-host 调用的独立窗口挂载入口
 */
export async function mountWindow(bridge: any) {
  (window as any).bridge = bridge;
  setToolkitCtx(bridge);

  if (typeof (window as any).__injectMomentNotesStyles === 'function') {
    (window as any).__injectMomentNotesStyles(document);
  }

  const unsubWinI18n = await bindToolkitI18n(bridge);
  await initStorage(bridge).catch(e => console.warn('[Mount] initStorage error:', e));

  const q = new URLSearchParams(window.location.search);
  const isDetached =
    q.get('view') === 'detached-note' ||
    bridge?.label?.startsWith('plugin-moment-notes-note-') ||
    bridge?.label?.includes('detached');

  document.body.innerHTML = '';
  document.body.style.cssText = 'margin:0;padding:0;width:100vw;height:100vh;overflow:hidden;background:transparent;';
  document.documentElement.style.background = 'transparent';

  const container = document.createElement('div');
  container.id = 'moment-notes-app-root';
  container.style.cssText = 'width:100%;height:100%;overflow:hidden;background:transparent;';
  document.body.appendChild(container);

  let targetComponent: any = App;
  if (isDetached) {
    document.documentElement.classList.add('detached-note-window');
    document.body.classList.add('detached-note-window');
    targetComponent = DetachedNoteWindow;
  } else {
    document.documentElement.classList.add('moment-notes-main-window');
    document.body.classList.add('moment-notes-main-window');
    targetComponent = App;
  }

  const app = createApp(targetComponent);
  const pinia = createPinia();
  app.use(pinia);
  initTooltip();
  app.mount(container);

  if (typeof bridge?.cleanup === 'function') {
    bridge.cleanup(() => {
      try {
        unsubWinI18n?.();
      } catch (_) {
      // ignore window cleanup errors
    }
      try {
        app.unmount();
      } catch {
        // ignore unmount errors
      }
    });
  }
}
