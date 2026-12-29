'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Users,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CartSummary, UserProfile } from '@/lib/types';
import type { GroupOrderSummaryRow, GroupOrderView } from '@/lib/groups';

interface RestaurantOption {
  id: string;
  name: string;
  cuisine: string;
  rating: number;
  estimated_eta_minutes: number;
}

export default function GroupOrderDialog({
  open,
  onClose,
  user,
  cartRestaurantId,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  cartRestaurantId?: string;
  onImported: (cart: CartSummary, groupTitle: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [origin, setOrigin] = useState('https://twiggy-genie-henna-tau.vercel.app');
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [restaurantId, setRestaurantId] = useState('');
  const [title, setTitle] = useState(`${user.name.split(' ')[0]}'s Group Order`);
  const [enforceGuardrails, setEnforceGuardrails] = useState(true);
  const [groups, setGroups] = useState<GroupOrderSummaryRow[]>([]);
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupOrderView | null>(null);
  const [creating, setCreating] = useState(false);
  const [merging, setMerging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const loadListAndRests = useCallback(async () => {
    const [restRes, grpRes] = await Promise.all([
      fetch(`/api/restaurants?city=${encodeURIComponent(user.city)}&limit=20`),
      fetch('/api/group'),
    ]);
    if (restRes.ok) {
      const data = await restRes.json();
      const opts = (data.restaurants ?? []) as RestaurantOption[];
      setRestaurants(opts);
      setRestaurantId((prev) => {
        if (prev && opts.some((o) => o.id === prev)) return prev;
        if (cartRestaurantId && opts.some((o) => o.id === cartRestaurantId)) return cartRestaurantId;
        return opts[0]?.id ?? '';
      });
    }
    if (grpRes.ok) {
      const data = await grpRes.json();
      const list = (data.groups ?? []) as GroupOrderSummaryRow[];
      setGroups(list);
      const firstOpen = list.find((g) => g.status === 'OPEN');
      if (!activeCode && firstOpen) setActiveCode(firstOpen.code);
    }
  }, [user.city, cartRestaurantId, activeCode]);

  const loadActiveGroup = useCallback(async (code: string) => {
    const res = await fetch(`/api/group/${encodeURIComponent(code)}`);
    if (res.ok) {
      const data = await res.json();
      setActiveGroup(data.group as GroupOrderView);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    loadListAndRests();
  }, [open, loadListAndRests]);

  useEffect(() => {
    if (!open || !activeCode) return;
    loadActiveGroup(activeCode);
    const id = setInterval(() => loadActiveGroup(activeCode), 4000);
    return () => clearInterval(id);
  }, [open, activeCode, loadActiveGroup]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant_id: restaurantId,
          title: title.trim() || `${user.name.split(' ')[0]}'s Group Order`,
          enforce_host_guardrails: enforceGuardrails,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create group order');
      const created = data.group as GroupOrderView;
      setActiveCode(created.code);
      setActiveGroup(created);
      await loadListAndRests();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group order');
    } finally {
      setCreating(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!activeCode) return;
    const res = await fetch(`/api/group/${encodeURIComponent(activeCode)}/items`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id: itemId }),
    });
    if (res.ok) {
      const data = await res.json();
      setActiveGroup(data.group as GroupOrderView);
    }
  };

  const handleMerge = async () => {
    if (!activeGroup) return;
    setMerging(true);
    setError(null);
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(activeGroup.code)}/merge`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not import group order');
      onImported(data.cart as CartSummary, activeGroup.title);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setMerging(false);
    }
  };

  const shareUrl = activeGroup ? `${origin}/group/${activeGroup.code}` : '';
  const copyShare = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="group-dialog-title"
      onClose={onClose}
      className="m-auto w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-0 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-orange-600" />
          <h1 id="group-dialog-title" className="text-base font-bold text-stone-900">
            Shareable Group Order
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close group order dialog"
          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="thin-scroll max-h-[80vh] space-y-5 overflow-y-auto p-5 text-sm">
        {/* Create New Group Order */}
        <form onSubmit={handleCreate} className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-stone-500">Start a New Shared Link</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Friday Team Lunch"
              maxLength={60}
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs focus:border-orange-500 focus:outline-none"
            />
            <select
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              required
              className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs focus:border-orange-500 focus:outline-none"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.cuisine})
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-start gap-2 text-xs text-stone-700">
            <input
              type="checkbox"
              checked={enforceGuardrails}
              onChange={(e) => setEnforceGuardrails(e.target.checked)}
              className="mt-0.5 accent-orange-600"
            />
            <span>
              Enforce my guardrails (<strong>{user.diet.toUpperCase()}</strong>
              {user.allergens.length > 0 ? `, no ${user.allergens.join(', ')}` : ''}) on items friends add
            </span>
          </label>
          <button
            type="submit"
            disabled={creating || !restaurantId}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Users className="h-3.5 w-3.5" />}
            Create Shareable Link
          </button>
        </form>

        {/* Active Group Tabs */}
        {groups.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {groups.slice(0, 6).map((g) => (
              <button
                key={g.code}
                type="button"
                onClick={() => setActiveCode(g.code)}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                  activeCode === g.code
                    ? 'border-orange-300 bg-orange-50 text-orange-800'
                    : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                }`}
              >
                {g.code} · {g.status} ({g.item_count})
              </button>
            ))}
          </div>
        )}

        {/* Active Group Details */}
        {activeGroup && (
          <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-stone-900">{activeGroup.title}</p>
                <p className="text-xs text-stone-500">
                  {activeGroup.restaurant.name} · {activeGroup.restaurant.cuisine} ({activeGroup.restaurant.city})
                </p>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  activeGroup.status === 'OPEN'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-stone-200 bg-stone-100 text-stone-600'
                }`}
              >
                {activeGroup.status}
              </span>
            </div>

            {activeGroup.enforce_host_guardrails && (
              <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                Enforcing {activeGroup.host.diet.toUpperCase()}
                {activeGroup.host.allergens.length > 0 ? ` · No ${activeGroup.host.allergens.join(', ')}` : ''}
              </div>
            )}

            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2">
              <code className="flex-1 truncate px-1 text-[11px] text-stone-800">{shareUrl}</code>
              <button
                type="button"
                onClick={copyShare}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <a
                href={`/group/${activeGroup.code}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-stone-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open
              </a>
            </div>

            {/* Live Items Grouped by Friend */}
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                Live Group Basket ({activeGroup.item_count} items · auto-syncs every 4s)
              </p>
              {activeGroup.participants.length === 0 ? (
                <p className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">
                  No items yet — share the link so friends can add dishes!
                </p>
              ) : (
                activeGroup.participants.map((p) => (
                  <div key={p.name} className="rounded-xl border border-stone-100 bg-stone-50 p-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-stone-800">
                      <span>{p.name}</span>
                      <span>₹{p.subtotal}</span>
                    </div>
                    <ul className="space-y-1">
                      {p.items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2 text-xs text-stone-600">
                          <span className="truncate">
                            {item.quantity}× {item.name} <span className="font-mono text-[10px] text-stone-400">({item.dish_id})</span>
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-medium text-stone-800">₹{item.line_total}</span>
                            {activeGroup.status === 'OPEN' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                title="Remove item"
                                className="text-stone-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs">
              <span className="text-stone-500">
                Subtotal ₹{activeGroup.subtotal} + Delivery ₹{activeGroup.delivery_fee}
              </span>
              <span className="text-sm font-extrabold text-stone-900">Total ₹{activeGroup.total_amount}</span>
            </div>

            {activeGroup.status === 'OPEN' && activeGroup.item_count > 0 && (
              <button
                type="button"
                onClick={handleMerge}
                disabled={merging}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-2.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {merging ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingBag className="h-4 w-4" />}
                Import to My Cart & Ask Genie to Preview
                <Sparkles className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      </div>
    </dialog>
  );
}
