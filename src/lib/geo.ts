export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

/**
 * Dataset-grounded city centroids derived from twiggy_genie_v1/restaurants.json.
 */
export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  bengaluru: {
    lat: 12.96801,
    lng: 77.5871,
    defaultAddress: '42 MG Road, Indiranagar, Bengaluru 560038',
  },
  mumbai: {
    lat: 19.05897,
    lng: 72.87822,
    defaultAddress: '18 Linking Road, Bandra West, Mumbai 400050',
  },
  delhi: {
    lat: 28.62248,
    lng: 77.21457,
    defaultAddress: '14 Connaught Place, New Delhi 110001',
  },
  hyderabad: {
    lat: 17.38923,
    lng: 78.48036,
    defaultAddress: '27 Road No. 12, Banjara Hills, Hyderabad 500034',
  },
  pune: {
    lat: 18.51159,
    lng: 73.87447,
    defaultAddress: '9 Lane 7, Koregaon Park, Pune 411001',
  },
  chennai: {
    lat: 13.06893,
    lng: 80.27467,
    defaultAddress: '55 Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006',
  },
};

export function normalizeCity(input?: string | null): SupportedCity {
  const key = (input ?? '').trim().toLowerCase();
  if (key === 'bangalore' || key === 'bengaluru' || key === 'blr') return 'Bengaluru';
  if (key === 'mumbai' || key === 'bombay' || key === 'bom') return 'Mumbai';
  if (key === 'delhi' || key === 'new delhi' || key === 'del' || key === 'ncr') return 'Delhi';
  if (key === 'hyderabad' || key === 'hyd') return 'Hyderabad';
  if (key === 'pune' || key === 'pnq') return 'Pune';
  if (key === 'chennai' || key === 'madras' || key === 'maa') return 'Chennai';
  return 'Bengaluru';
}

export function getCityDefaults(city: string): { city: SupportedCity; lat: number; lng: number; defaultAddress: string } {
  const normalized = normalizeCity(city);
  const meta = CITY_COORDS[normalized.toLowerCase()] ?? CITY_COORDS.bengaluru;
  return { city: normalized, ...meta };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Deterministic distance-based travel estimate for Indian urban food delivery.
 * Baseline 5 min pickup/hand-off + 3.2 min/km travel, floor 8 min.
 */
export function estimateTravelMinutes(distanceKm: number): number {
  return Math.max(8, Math.round(distanceKm * 3.2 + 5));
}

/**
 * Required formula: Delivery ETA = prep_minutes + distance-based travel time.
 */
export function calculateDeliveryEta(prepMinutes: number, distanceKm: number): number {
  return Math.max(10, Math.round(prepMinutes + estimateTravelMinutes(distanceKm)));
}

/**
 * IST time-of-day meal context (used for Bonus time-aware suggestions).
 */
export function getISTMealContext(): { hour: number; meal: string; hint: string } {
  const now = new Date();
  const istString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit' });
  const hour = Number.parseInt(istString, 10) % 24;
  if (hour >= 6 && hour < 11) {
    return { hour, meal: 'breakfast', hint: 'Morning in India — South Indian idli, dosa, or upma are popular now.' };
  }
  if (hour >= 11 && hour < 16) {
    return { hour, meal: 'lunch', hint: 'Lunchtime — thalis, biryanis, salads, and bowls are popular now.' };
  }
  if (hour >= 16 && hour < 19) {
    return { hour, meal: 'evening snacks', hint: 'Evening chai time — street food, chaat, vada pav, and light snacks are popular now.' };
  }
  if (hour >= 19 && hour < 23) {
    return { hour, meal: 'dinner', hint: 'Dinner time — North Indian curries, biryani, Chinese, and desserts are popular now.' };
  }
  return { hour, meal: 'late-night', hint: 'Late night — note that only restaurants open 18:00-02:00 may be operating late.' };
}
