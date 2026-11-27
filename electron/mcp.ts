import { createServer, type Server as HttpServer } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getCat, getCats, getSettings, updateSettings } from './store.js';
import type { Settings } from './types.js';

const settingsSchema = z.object({
  scale: z.number().min(0.2).max(1.5).optional(),
  showKeyBubbles: z.boolean().optional(), soundEnabled: z.boolean().optional(), meowEnabled: z.boolean().optional(),
  alwaysOnTop: z.boolean().optional(), clickThroughLocked: z.boolean().optional(),
  autostart: z.boolean().optional(), keyboardLayout: z.enum(['65', '108']).optional(),
  keyboardOrientation: z.enum(['cat', 'viewer']).optional(),
});
const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });

function makeMcpServer(): McpServer {
  const server = new McpServer({ name: 'typing-cat', version: '0.1.0' });
  server.registerTool('list_cats', { description: 'List available cats and active cat' },
    () => result({ cats: getCats(), activeId: getSettings().catBreed }));
  server.registerTool('switch_cat', { description: 'Switch active cat', inputSchema: { id: z.string() } },
    async ({ id }) => { if (!getCat(id)) throw new Error('Cat not found'); updateSettings({ catBreed: id }); return result({ ok: true }); });
  server.registerTool('get_settings', { description: 'Read app settings' }, () => result(getSettings()));
  server.registerTool('update_settings', { description: 'Change desktop pet settings', inputSchema: settingsSchema.shape },
    async patch => result(updateSettings(patch as Partial<Settings>)));
  return server;
}

let httpServer: HttpServer | null = null;
export async function startMcpHttp(): Promise<void> {
  if (httpServer) return;
  httpServer = createServer(async (req, res) => {
    if (req.url !== '/mcp') { res.writeHead(404).end(); return; }
    if (req.headers.host !== '127.0.0.1:27420' && req.headers.host !== 'localhost:27420') {
      res.writeHead(403).end(); return;
    }
    const origin = req.headers.origin;
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
      res.writeHead(403).end(); return;
    }
    const server = makeMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { void server.close(); });
    try { await server.connect(transport); await transport.handleRequest(req, res); }
    catch { if (!res.headersSent) res.writeHead(500).end(); }
  });
  try { await new Promise<void>((resolve, reject) => httpServer!.once('error', reject).listen(27420, '127.0.0.1', resolve)); }
  catch (error) { httpServer = null; throw error; }
}

export async function stopMcpHttp(): Promise<void> {
  const server = httpServer;
  httpServer = null;
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
}

export async function runMcpStdio(): Promise<void> {
  const server = makeMcpServer();
  await server.connect(new StdioServerTransport());
}
