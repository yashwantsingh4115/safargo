import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import Map from './Map.jsx';
import { PLACES } from './places.js';

const socket = io();
const STATUS = {
  searching: 'Driver dhundh rahe hain…',
  accepted: 'Driver aa raha hai',
  arrived: 'Driver pickup par pahunch gaya',
  ongoing: 'Ride chal rahi hai',
  completed: 'Ride poori ho gayi 🎉',
  cancelled: 'Ride cancel ho gayi',
};

export default function App() {
  const [user, setUser] = useState(null);
  const [ride, setRide] = useState(null);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  const [options, setOptions] = useState(null);

  async function send(event, data = {}) {
    setError('');
    try {
      const res = await socket.timeout(5000).emitWithAck(event, data);
      if (res.error) setError(res.error);
      return res;
    } catch {
      setError('Server se connection nahi ho raha');
      return { error: true };
    }
  }

  function apply(res) {
    sessionStorage.setItem('token', res.token);
    setUser(res.user);
    setRide(res.ride);
    setRequests(res.requests);
  }

  useEffect(() => {
    const resume = async () => {
      const token = sessionStorage.getItem('token');
      if (!token) return;
      const res = await send('resume', { token });
      if (!res.error) return apply(res);
      sessionStorage.removeItem('token');
      setUser(null);
      setRide(null);
    };
    socket.on('connect', resume);
    socket.on('ride', setRide);
    socket.on('requests', setRequests);
    if (socket.connected) resume();
    return () => {
      socket.off('connect', resume);
      socket.off('ride', setRide);
      socket.off('requests', setRequests);
    };
  }, []);

  useEffect(() => {
    setOptions(null);
    if (!user || !pickup || !drop) return;
    let stale = false;
    send('estimate', { pickup, drop }).then((res) => !stale && setOptions(res.options ?? null));
    return () => { stale = true; };
  }, [user, pickup, drop]);

  if (!user) return <Join onJoin={async (form) => { const r = await send('join', form); if (!r.error) apply(r); }} error={error} />;

  const active = ride && !['completed', 'cancelled'].includes(ride.status);
  const isRider = user.role === 'rider';
  const pick = (p) => (!pickup || drop ? (setPickup(p), setDrop(null)) : setDrop(p));

  return (
    <main className="layout">
      <aside className="panel">
        <header>
          <h1>SafarGo</h1>
          <p>{user.name} · {user.role}{user.vehicle ? ` · ${user.vehicle}` : ''}</p>
          <button className="link" onClick={() => { sessionStorage.removeItem('token'); location.reload(); }}>Logout</button>
        </header>

        {error && <p className="error" role="alert">{error}</p>}

        {ride && (
          <section className="card">
            <h2>{STATUS[ride.status]}</h2>
            <p>{ride.pickup.label} → {ride.drop.label}</p>
            <p><strong>₹{ride.fare}</strong> · {ride.km} km · {ride.vehicle}</p>
            {ride.driverName && isRider && <p>Driver: {ride.driverName}</p>}
            {!isRider && <p>Rider: {ride.riderName}</p>}
            {isRider && active && ride.status !== 'ongoing' && <p className="otp">OTP {ride.otp}</p>}
            {!isRider && ride.status === 'accepted' && <button onClick={() => send('arrived')}>Pahunch gaya</button>}
            {!isRider && ride.status === 'arrived' && <OtpForm onSubmit={(otp) => send('start', { otp })} />}
            {!isRider && ride.status === 'ongoing' && <button onClick={() => send('complete')}>Ride complete karo</button>}
            {active && ride.status !== 'ongoing' && <button className="secondary" onClick={() => send('cancel')}>Cancel</button>}
            {!active && <button onClick={() => { setRide(null); setPickup(null); setDrop(null); }}>Theek hai</button>}
          </section>
        )}

        {!ride && isRider && (
          <section>
            <PlaceSelect label="Pickup" value={pickup} onChange={setPickup} />
            <PlaceSelect label="Drop" value={drop} onChange={setDrop} />
            <p className="hint">Ya map par click karo: pehle pickup, phir drop.</p>
            {options && Object.entries(options).map(([id, o]) => (
              <button key={id} className="option" onClick={() => send('request', { pickup, drop, vehicle: id })}>
                <span>{o.label}<small>{o.km} km · {o.minutes} min</small></span>
                <strong>₹{o.fare}</strong>
              </button>
            ))}
          </section>
        )}

        {!ride && !isRider && (
          <section>
            <h2>Ride requests</h2>
            {requests.length === 0 && <p className="hint">Abhi koi request nahi. Dusre tab me rider banke book karo.</p>}
            {requests.map((r) => (
              <button key={r.id} className="option" onClick={() => send('accept', { id: r.id })}>
                <span>{r.riderName}<small>{r.pickup.label} → {r.drop.label}</small></span>
                <strong>₹{r.fare}</strong>
              </button>
            ))}
          </section>
        )}
      </aside>

      <Map
        pickup={ride?.pickup ?? pickup}
        drop={ride?.drop ?? drop}
        driver={active ? ride.driverPos : null}
        onPick={isRider && !ride ? pick : undefined}
      />
    </main>
  );
}

function Join({ onJoin, error }) {
  const [form, setForm] = useState({ name: '', role: 'rider', vehicle: 'auto' });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <form className="join" onSubmit={(e) => { e.preventDefault(); onJoin(form); }}>
      <h1>SafarGo</h1>
      <p className="hint">Demo app: koi asli ride ya payment nahi.</p>
      <label>Naam<input value={form.name} onChange={set('name')} maxLength={40} required /></label>
      <label>Main hoon
        <select value={form.role} onChange={set('role')}>
          <option value="rider">Rider</option>
          <option value="driver">Driver</option>
        </select>
      </label>
      {form.role === 'driver' && (
        <label>Vehicle
          <select value={form.vehicle} onChange={set('vehicle')}>
            <option value="bike">Bike</option>
            <option value="auto">Auto</option>
            <option value="cab">Cab</option>
          </select>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button>Shuru karo</button>
    </form>
  );
}

function PlaceSelect({ label, value, onChange }) {
  const index = PLACES.findIndex((p) => p.label === value?.label);
  return (
    <label>{label}
      <select value={index >= 0 ? index : value ? 'map' : ''} onChange={(e) => onChange(PLACES[e.target.value] ?? null)}>
        <option value="">Chuno…</option>
        {value && index < 0 && <option value="map">Map point</option>}
        {PLACES.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
      </select>
    </label>
  );
}

function OtpForm({ onSubmit }) {
  const [otp, setOtp] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(otp); }}>
      <label>Rider ka OTP<input value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" maxLength={4} required /></label>
      <button>Ride start</button>
    </form>
  );
}
