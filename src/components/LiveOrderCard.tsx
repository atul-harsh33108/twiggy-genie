'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Bike, Utensils, XCircle, Loader2 } from 'lucide-react';
import type { OrderTrackingView } from '@/lib/types';

const STATUS_BADGE: Record<string, string> = {
  PLACED: 'bg-blue-50 text-blue-700 border-blue-200',
  ACCEPTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PREPARING: 'bg-amber-50 text-amber-800 border-amber-200',
  OUT_FOR_DELIVERY: 'bg-orange-50 text-orange-700 border-orange-200',
  DELIVERED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function LiveOrderCard({
  initialOrder,
  onOrderUpdated,
}: {
  initialOrder: OrderTrackingView;
  onOrderUpdated?: (order: OrderTrackingView) => void;
}) {
  const [order, setOrder] = useState<OrderTrackingView>(initialOrder);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;

    const es = new EventSource(`/api/orders/${order.id}/stream`);
    es.addEventListener('status', (ev) => {
      try {
        const next = JSON.parse((ev as MessageEvent).data) as OrderTrackingView;
        setOrder(next);
        onOrderUpdated?.(next);
      } catch {
        // ignore parse issues
      }
    });
    es.addEventListener('done', (ev) => {
      try {
        const next = JSON.parse((ev as MessageEvent).data) as OrderTrackingView;
        setOrder(next);
        onOrderUpdated?.(next);
      } catch {
        // ignore
      }
      es.close();
    });
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [order.id, order.status, onOrderUpdated]);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Cancelled from Genie live tracker' }),
      });
      if (res.ok) {
        const next = (await res.json()) as OrderTrackingView;
        setOrder(next);
        onOrderUpdated?.(next);
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="mt-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Live Order Tracker</p>
          <p className="text-sm font-semibold text-stone-900">{order.restaurant_name}</p>
          <p className="font-mono text-[11px] text-stone-500">ID: {order.id.slice(0, 8)}… · ₹{order.total_amount}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${
            STATUS_BADGE[order.status] ?? 'bg-stone-100 text-stone-700 border-stone-200'
          }`}
        >
          {order.status === 'OUT_FOR_DELIVERY' && <Bike className="h-3.5 w-3.5" />}
          {order.status === 'PREPARING' && <Utensils className="h-3.5 w-3.5" />}
          {order.status === 'DELIVERED' && <CheckCircle2 className="h-3.5 w-3.5" />}
          {order.status === 'CANCELLED' && <XCircle className="h-3.5 w-3.5" />}
          {(order.status === 'PLACED' || order.status === 'ACCEPTED') && <Clock className="h-3.5 w-3.5" />}
          {order.status.replace(/_/g, ' ')}
        </span>
      </div>

      {order.status !== 'CANCELLED' ? (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-5 gap-1">
            {order.timeline.map((step) => (
              <div key={step.status} className="flex flex-col items-center gap-1 text-center">
                <div
                  className={`h-1.5 w-full rounded-full transition-colors ${
                    step.completed ? 'bg-orange-500' : 'bg-stone-200'
                  }`}
                />
                <span className={`text-[10px] leading-tight ${step.current ? 'font-bold text-orange-700' : 'text-stone-400'}`}>
                  {step.status === 'OUT_FOR_DELIVERY' ? 'ON WAY' : step.status}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-1 text-xs text-stone-500">
            <span>
              {order.status === 'DELIVERED'
                ? 'Delivered safely to your address.'
                : `ETA ~${order.eta_remaining_minutes} min (live simulated updates via SSE)`}
            </span>
            {order.cancellable && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                {cancelling && <Loader2 className="h-3 w-3 animate-spin" />}
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-rose-600">{order.cancel_reason ?? 'This order was cancelled.'}</p>
      )}
    </div>
  );
}
