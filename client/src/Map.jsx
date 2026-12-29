import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CENTER } from './places.js';

const COLORS = { pickup: '#0f9d76', drop: '#d9480f', driver: '#1d4ed8' };

export default function Map({ pickup, drop, driver, onPick }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    map.current = L.map(el.current).setView(CENTER, 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on('click', (e) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng, label: 'Map point' }));
    return () => map.current.remove();
  }, []);

  useEffect(() => {
    layer.current.clearLayers();
    for (const [type, p] of Object.entries({ pickup, drop, driver })) {
      if (!p) continue;
      L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', weight: 3, fillColor: COLORS[type], fillOpacity: 1 })
        .bindTooltip(type)
        .addTo(layer.current);
    }
    if (pickup && drop) {
      L.polyline([[pickup.lat, pickup.lng], [drop.lat, drop.lng]], { dashArray: '6 8', color: '#334155' }).addTo(layer.current);
    }
  }, [pickup, drop, driver]);

  useEffect(() => {
    if (pickup && drop) map.current.fitBounds([[pickup.lat, pickup.lng], [drop.lat, drop.lng]], { padding: [50, 50] });
  }, [pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  return <div className="map" ref={el} />;
}
