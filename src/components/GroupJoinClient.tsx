'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  ShieldCheck,
  ShieldAlert,
  Plus,
  Trash2,
  Loader2,
  Search,
  Sparkles,
  Flame,
  Clock,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import type { GroupOrderView } from '@/lib/groups';

export default function GroupJoinClient({ code }: { code: string }) {
  const [group, setGroup] = useState<GroupOrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [participantName, setParticipantName] = useState('');
  const [search, setSearch] = useState('');
  const [safeOnly, setSafeOnly] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('twiggy_group_name');
    if (saved) setParticipantName(saved);
  }, []);

  const updateName = (v: string) => {
    setParticipantName(v);
    if (typeof window !== 'undefined') window.localStorage.setItem('twiggy_group_name', v);
  };

  const loadGroup = useCallback(async (withMenu = true) => {
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(code)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Group order not found');
      setGroup((prev) => {
        const next = data.group as GroupOrderView;
        if (!withMenu && prev?.menu && !next.menu) {
          return { ...next, menu: prev.menu };
        }
        return next;
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load group order');
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    loadGroup(true);
    const id = setInterval(() => loadGroup(false), 4000);
    return () => clearInterval(id);
  }, [loadGroup]);

  const filteredMenu = useMemo(() => {
    const list = group?.menu ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((d) => {
      if (safeOnly && !d.safe_for_group) return false;
      if (q && !`${d.name} ${d.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [group?.menu, search, safeOnly]);

  const handleAdd = async (dishId: string) => {
    const name = participantName.trim();
    if (!name) {
      setActionError('Please enter your name at the top before adding dishes.');
      return;
    }
    setAddingId(dishId);
    setActionError(null);
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(code)}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participant_name: name, dish_id: dishId, quantity: 1 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add dish');
      setGroup((prev) => ({ ...(data.group as GroupOrderView), menu: prev?.menu }));
      setJustAdded(dishId);
      setTimeout(() => setJustAdded((cur) => (cur === dishId ? null : cur)), 1400);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Add failed');
    } finally {
      setAddingId(null);
    }
  };

  const handleRemove = async (itemId: string) => {
    setActionError(null);
    const res = await fetch(`/api/group/${encodeURIComponent(code)}/items`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id: itemId }),
    });
    const data = await res.json();
    if (res.ok) {
      setGroup((prev) => ({ ...(data.group as GroupOrderView), menu: prev?.menu }));
    } else {
      setActionError(data.error || 'Could not remove item');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <Loader2 className="h-7 w-7 animate-spin text-orange-600" />
      </div>
    );
  }

  if (error || !group) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
        <Users className="h-10 w-10 text-stone-300" />
        <h1 className="text-xl font-bold text-stone-900">Group Order Not Found</h1>
        <p className="text-sm text-stone-500">{error ?? 'This link may be invalid or expired.'}</p>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-orange-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Twiggy Genie
        </Link>
      </main>
    );
  }

  const closed = group.status !== 'OPEN' || group.is_expired;

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white shadow-sm"
              title="Open Twiggy Genie"
            >
              <Sparkles className="h-5 w-5" />
            </Link>
            <div>
              <p className="text-sm font-extrabold text-stone-900">{group.title}</p>
              <p className="text-xs text-stone-500">
                Hosted by <strong>{group.host.name}</strong> · {group.restaurant.name} ({group.restaurant.city})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {group.enforce_host_guardrails && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                {group.host.diet.toUpperCase()}
                {group.host.allergens.length > 0 ? ` · No ${group.host.allergens.join(', ')}` : ''}
              </span>
            )}
            <span
              className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-bold ${
                closed
                  ? 'border-stone-200 bg-stone-100 text-stone-600'
                  : 'border-orange-200 bg-orange-50 text-orange-700'
              }`}
            >
              {group.code} · {group.is_expired ? 'EXPIRED' : group.status}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[1fr_360px]">
        {/* Left: Menu */}
        <section className="space-y-4">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  Your Name (shown on basket)
                </span>
                <input
                  type="text"
                  value={participantName}
                  onChange={(e) => updateName(e.target.value)}
                  placeholder="e.g. Priya, Rohan..."
                  maxLength={40}
                  disabled={closed}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none disabled:bg-stone-100"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  Search {group.restaurant.name} Menu
                </span>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter dishes..."
                    className="w-full rounded-xl border border-stone-300 py-2 pl-9 pr-3 text-sm focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </label>
            </div>
            {group.enforce_host_guardrails && (
              <label className="mt-3 inline-flex items-center gap-2 text-xs text-stone-600">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => setSafeOnly(e.target.checked)}
                  className="accent-emerald-600"
                />
                Show only dishes safe for host&apos;s guardrails (unsafe dishes are blocked in code too)
              </label>
            )}
          </div>

          {actionError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{actionError}</span>
            </div>
          )}

          {closed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              This group order is <strong>{group.is_expired ? 'expired' : group.status.toLowerCase()}</strong> and no longer accepts new items.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {filteredMenu.map((dish) => {
              const blocked = !dish.safe_for_group;
              return (
                <div
                  key={dish.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                    blocked
                      ? 'border-rose-100 bg-rose-50/40 opacity-85'
                      : 'border-stone-200 bg-white shadow-xs hover:border-orange-200'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-stone-900">{dish.name}</p>
                        <p className="font-mono text-[10px] text-stone-400">
                          {dish.id} · {dish.veg_type.toUpperCase()}
                          {dish.jain_friendly ? ' · JAIN' : ''}
                        </p>
                      </div>
                      <span className="text-sm font-extrabold text-stone-900">₹{dish.price}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                      <span className="inline-flex items-center gap-0.5">
                        <Flame className="h-3 w-3 text-orange-500" /> {dish.spice_level}/5
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3" /> {dish.prep_minutes}m prep
                      </span>
                      {dish.allergens.length > 0 && (
                        <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600">
                          {dish.allergens.join(', ')}
                        </span>
                      )}
                    </div>

                    {blocked && dish.safety_reason && (
                      <p className="mt-2 rounded-lg bg-rose-100/70 px-2 py-1 text-[10px] text-rose-700">
                        {dish.safety_reason}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={closed || addingId === dish.id}
                    onClick={() => handleAdd(dish.id)}
                    className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition disabled:opacity-50 ${
                      blocked
                        ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                        : justAdded === dish.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-orange-600 text-white hover:bg-orange-700'
                    }`}
                  >
                    {addingId === dish.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : justAdded === dish.id ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    {justAdded === dish.id ? 'Added!' : blocked ? 'Test Guardrail Block' : 'Add to Group Basket'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Live Shared Basket */}
        <aside className="lg:sticky lg:top-20 lg:h-fit">
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-orange-600" />
                <h2 className="text-sm font-bold text-stone-900">Live Group Basket</h2>
              </div>
              <span className="text-[11px] font-medium text-stone-400">Syncs every 4s</span>
            </div>

            {group.participants.length === 0 ? (
              <p className="py-8 text-center text-xs text-stone-400">
                No dishes added yet. Enter your name and add something tasty!
              </p>
            ) : (
              <div className="space-y-3">
                {group.participants.map((p) => (
                  <div key={p.name} className="rounded-xl bg-stone-50 p-3">
                    <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-stone-900">
                      <span>{p.name}</span>
                      <span>₹{p.subtotal}</span>
                    </div>
                    <ul className="space-y-1">
                      {p.items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2 text-xs text-stone-600">
                          <span className="truncate">
                            {item.quantity}× {item.name}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="font-medium text-stone-800">₹{item.line_total}</span>
                            {!closed && (
                              <button
                                type="button"
                                onClick={() => handleRemove(item.id)}
                                title="Remove item"
                                className="text-stone-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                <div className="space-y-1 border-t border-stone-200 pt-3 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal ({group.item_count} items)</span>
                    <span>₹{group.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Delivery Fee {group.delivery_fee === 0 && '(Free > ₹300)'}</span>
                    <span>₹{group.delivery_fee}</span>
                  </div>
                  <div className="flex justify-between pt-1 text-sm font-extrabold text-stone-900">
                    <span>Total</span>
                    <span>₹{group.total_amount}</span>
                  </div>
                </div>
                {group.exceeds_2000_threshold && (
                  <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                    Total exceeds ₹2,000 — host will confirm twice before checkout.
                  </p>
                )}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
