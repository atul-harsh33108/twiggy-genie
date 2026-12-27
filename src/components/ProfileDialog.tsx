'use client';

import { useEffect, useRef, useState } from 'react';
import { X, ShieldCheck, Loader2 } from 'lucide-react';
import type { Diet, UserProfile } from '@/lib/types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish', 'tree_nut'];

export default function ProfileDialog({
  open,
  onClose,
  user,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  onSaved: (updated: UserProfile) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.budget);
    setError(null);
  }, [user, open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city, address, diet, allergens, budget: Number(budget) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update profile');
      onSaved(data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="profile-dialog-title"
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-2xl border border-stone-200 bg-white p-0 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          <h1 id="profile-dialog-title" className="text-base font-bold text-stone-900">
            Safety Profile & Guardrails
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile dialog"
          className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSave} className="space-y-4 p-5 text-sm">
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          These rules are enforced in <strong>backend code</strong> inside both the Commerce API and MCP tools — the agent can never bypass them.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-600">City</span>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-600">Diet</span>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-Veg</option>
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-600">Delivery Address</span>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-600">Default Budget (₹)</span>
          <input
            type="number"
            min={50}
            max={50000}
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            required
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          />
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-stone-600">Allergens to Block</span>
          <div className="flex flex-wrap gap-2">
            {ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                      : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100'
                  }`}
                >
                  {active ? `✕ ${a}` : a}
                </button>
              );
            })}
          </div>
        </div>

        {error && <p className="text-xs text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Guardrails
          </button>
        </div>
      </form>
    </dialog>
  );
}
