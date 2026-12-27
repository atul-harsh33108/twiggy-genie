'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Check, X, Terminal } from 'lucide-react';

export default function McpConnectDialog({
  open,
  onClose,
  token,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [origin, setOrigin] = useState('https://your-app.vercel.app');

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const mcpUrl = `${origin}/mcp`;
  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || '<YOUR_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  const curlSnippet = `curl -X POST ${origin}/api/eval/token \\\n  -H "Content-Type: application/json" \\\n  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

  const copy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="mcp-dialog-title"
      onClose={onClose}
      className="m-auto w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-0 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-5 w-5 text-orange-600" />
          <h1 id="mcp-dialog-title" className="text-base font-bold text-stone-900">
            Connect Any MCP Client
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close MCP connection dialog"
          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 p-5 text-sm">
        <p className="text-stone-600">
          Twiggy Genie exposes a remote <strong>Streamable HTTP</strong> MCP server at{' '}
          <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs font-semibold">/mcp</code> with per-user Bearer auth and all 8 tools.
        </p>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">MCP Server URL</span>
            <button
              type="button"
              onClick={() => copy('url', mcpUrl)}
              className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 hover:text-orange-700"
            >
              {copiedKey === 'url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'url' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs text-stone-800">{mcpUrl}</pre>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Claude Desktop / Cursor / MCP Inspector Config
            </span>
            <button
              type="button"
              onClick={() => copy('cfg', configSnippet)}
              className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 hover:text-orange-700"
            >
              {copiedKey === 'cfg' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'cfg' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-stone-800 bg-stone-950 p-3 text-xs text-emerald-300">{configSnippet}</pre>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Fresh Eval Token Endpoint
            </span>
            <button
              type="button"
              onClick={() => copy('curl', curlSnippet)}
              className="inline-flex items-center gap-1 text-xs font-medium text-orange-600 hover:text-orange-700"
            >
              {copiedKey === 'curl' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'curl' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-[11px] text-stone-800">{curlSnippet}</pre>
        </div>
      </div>
    </dialog>
  );
}
