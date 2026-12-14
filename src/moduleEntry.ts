/**
 * Partner module entry point helpers.
 *
 * Partners call createModuleEntry() once at the top of their bundle. The SDK
 * sets window.__pasipotiModule__ so the module-runner.html shell can invoke
 * render() for each slot. All host data comes through the postMessage bridge
 * exposed by window.__pasipotiHost__ (set by module-runner.html).
 */

export type HostUser = { id: string; name: string; tier: string } | null;

interface HostBridge {
  getUser(): Promise<HostUser>;
  getCourses(limit?: number): Promise<unknown[]>;
  getConfig(): unknown;
  navigate(path: string): void;
  reportError(message: string, stack?: string): void;
}

function getBridge(): HostBridge {
  const b = (window as any).__pasipotiHost__ as HostBridge | undefined;
  if (!b) throw new Error('[pasipoti-sdk] __pasipotiHost__ not found — are you running inside the module-runner?');
  return b;
}

// ── Hooks (vanilla JS — React-free so partners can use any framework) ────────

/** Resolve the current learner/creator context from the host. No token is exposed. */
export function useHostUser(): Promise<HostUser> {
  return getBridge().getUser();
}

/** Request the user's course list from the host. */
export function useHostCourses(limit?: number): Promise<unknown[]> {
  return getBridge().getCourses(limit);
}

/** Read the org-level configJson for this module installation (synchronous). */
export function useHostConfig(): unknown {
  return getBridge().getConfig();
}

// ── Tool registration ────────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler(input: Record<string, unknown>): Promise<unknown>;
}

const registeredTools = new Map<string, ToolDefinition>();

export function defineTool(
  name: string,
  description: string,
  inputSchema: Record<string, unknown>,
  handler: (input: Record<string, unknown>) => Promise<unknown>,
): void {
  registeredTools.set(name, { name, description, inputSchema, handler });
}

// ── Module entry ─────────────────────────────────────────────────────────────

export type SlotHandler = (ctx: { user: HostUser; config: unknown }) => void;

export interface ModuleEntryOptions {
  tools?: ToolDefinition[];
  [slot: string]: SlotHandler | ToolDefinition[] | undefined;
}

/**
 * Main entry point for partner modules.
 *
 * ```ts
 * import { createModuleEntry, defineTool } from '@pasipoti/sdk';
 * createModuleEntry({
 *   'student.dashboard.widget': ({ user, config }) => { ... },
 *   tools: [defineTool('my_tool', 'Does X', {}, async () => {})],
 * });
 * ```
 */
export function createModuleEntry(options: ModuleEntryOptions): void {
  const { tools: optionTools, ...slotHandlers } = options;
  if (optionTools) {
    for (const tool of optionTools) {
      registeredTools.set(tool.name, tool);
    }
  }
  (window as any).__pasipotiModule__ = {
    async render(slot: string, configJson: unknown) {
      const bridge = getBridge();

      let user: HostUser = null;
      try { user = await bridge.getUser(); } catch (_) {}

      const handler = slotHandlers[slot];
      if (typeof handler !== 'function') {
        console.warn(`[pasipoti-sdk] No handler registered for slot "${slot}"`);
        return;
      }

      try {
        (handler as SlotHandler)({ user, config: configJson });
      } catch (err: any) {
        bridge.reportError(String(err?.message ?? err), String(err?.stack ?? ''));
      }
    },

    /** Called by the host bridge when a tool invocation arrives via postMessage. */
    async invokeTool(name: string, input: Record<string, unknown>) {
      const tool = registeredTools.get(name);
      if (!tool) throw new Error(`Tool "${name}" not registered`);
      return tool.handler(input);
    },
  };
}
