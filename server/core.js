export const VEHICLES = {
  bike: { label: 'Bike', base: 20, perKm: 7, speedKmh: 30 },
  auto: { label: 'Auto', base: 30, perKm: 11, speedKmh: 25 },
  cab:  { label: 'Cab',  base: 50, perKm: 16, speedKmh: 28 },
};

const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Straight-line distance x 1.3 approximates road distance without a paid routing API.
export function estimate(pickup, drop) {
  const km = distanceKm(pickup, drop) * 1.3;
  return Object.fromEntries(
    Object.entries(VEHICLES).map(([id, v]) => [
      id,
      {
        label: v.label,
        km: Number(km.toFixed(1)),
        fare: Math.round(v.base + v.perKm * km),
        minutes: Math.max(1, Math.round((km / v.speedKmh) * 60)),
      },
    ]),
  );
}

export function isPoint(p) {
  return Boolean(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

export function cleanText(value, max = 40) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
}

export function moveTowards(from, to, stepKm) {
  const d = distanceKm(from, to);
  if (d <= stepKm) return { lat: to.lat, lng: to.lng };
  const t = stepKm / d;
  return { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t };
}
