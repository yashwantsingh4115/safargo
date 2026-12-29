import { randomInt, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Server } from 'socket.io';
import { VEHICLES, estimate, isPoint, cleanText, moveTowards } from './core.js';

const DIST = fileURLToPath(new URL('../client/dist', import.meta.url));
const SESSION_TTL = 2 * 60 * 60 * 1000;
const ACTIVE = ['searching', 'accepted', 'arrived', 'ongoing'];

export function createApp({ botDelayMs = 8000, tickMs = 1000 } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({
    // OpenStreetMap tile servers require a Referer header.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'https://tile.openstreetmap.org'],
        'upgrade-insecure-requests': null,
      },
    },
  }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 100 }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/api/vehicles', (_req, res) => res.json(VEHICLES));
  if (existsSync(DIST)) app.use(express.static(DIST));

  const server = createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 4096 });

  // In-memory state: simple to run, resets on restart, single instance only.
  const users = new Map(); // token -> user
  const rides = new Map(); // id -> ride

  const room = (token) => `user:${token}`;
  const activeRide = (token) =>
    [...rides.values()].find((r) => ACTIVE.includes(r.status) && (r.rider === token || r.driver === token));

  function view(ride, token) {
    const { rider, driver, otp, timer, ...safe } = ride;
    return {
      ...safe,
      riderName: users.get(rider)?.name,
      driverName: driver === 'bot' ? 'Demo Driver' : users.get(driver)?.name,
      otp: token === rider ? otp : undefined,
      isBot: driver === 'bot',
    };
  }

  function publish(ride) {
    for (const token of [ride.rider, ride.driver]) {
      if (token && token !== 'bot') io.to(room(token)).emit('ride', view(ride, token));
    }
  }

  function openRequests(driver) {
    return [...rides.values()]
      .filter((r) => r.status === 'searching' && r.vehicle === driver.vehicle)
      .map((r) => view(r));
  }

  function refreshDrivers() {
    for (const [token, u] of users) {
      if (u.role === 'driver') io.to(room(token)).emit('requests', openRequests(u));
    }
  }

  function finish(ride, status) {
    clearTimeout(ride.timer);
    clearInterval(ride.timer);
    ride.status = status;
    publish(ride);
    rides.delete(ride.id);
    refreshDrivers();
  }

  // The bot lets one person try the whole flow without a second tab.
  function startBot(ride) {
    if (ride.status !== 'searching') return;
    ride.driver = 'bot';
    ride.status = 'accepted';
    ride.driverPos = { lat: ride.pickup.lat + 0.012, lng: ride.pickup.lng + 0.012 };
    publish(ride);
    refreshDrivers();
    let waited = 0;
    ride.timer = setInterval(() => {
      if (ride.status === 'accepted') {
        ride.driverPos = moveTowards(ride.driverPos, ride.pickup, 0.2);
        if (ride.driverPos.lat === ride.pickup.lat && ride.driverPos.lng === ride.pickup.lng) ride.status = 'arrived';
      } else if (ride.status === 'arrived') {
        if (++waited >= 3) ride.status = 'ongoing';
      } else {
        ride.driverPos = moveTowards(ride.driverPos, ride.drop, 0.35);
        if (ride.driverPos.lat === ride.drop.lat && ride.driverPos.lng === ride.drop.lng) {
          return finish(ride, 'completed');
        }
      }
      publish(ride);
    }, tickMs);
  }

  io.on('connection', (socket) => {
    let token = null;
    let hits = 0;
    const reset = setInterval(() => (hits = 0), 10_000);
    socket.on('disconnect', () => {
      clearInterval(reset);
      if (token && users.has(token)) users.get(token).seen = Date.now();
    });

    // Every event: rate limit, require an ack, never crash on bad input.
    const on = (event, handler) =>
      socket.on(event, (data, ack) => {
        if (typeof ack !== 'function') return;
        if (++hits > 60) return ack({ error: 'Bahut zyada requests, thoda ruko' });
        try {
          ack(handler(data ?? {}) ?? { ok: true });
        } catch (err) {
          ack({ error: err.expose ? err.message : 'Kuch galat ho gaya' });
        }
      });

    const fail = (message) => {
      throw Object.assign(new Error(message), { expose: true });
    };
    const me = () => users.get(token) ?? fail('Pehle join karo');
    const enter = (t) => {
      if (token) socket.leave(room(token));
      token = t;
      socket.join(room(t));
      const u = users.get(t);
      const ride = activeRide(t);
      return {
        token: t,
        user: { name: u.name, role: u.role, vehicle: u.vehicle },
        ride: ride ? view(ride, t) : null,
        requests: u.role === 'driver' ? openRequests(u) : [],
      };
    };

    on('join', ({ name, role, vehicle }) => {
      const clean = cleanText(name);
      if (!clean) fail('Naam likho');
      if (!['rider', 'driver'].includes(role)) fail('Role galat hai');
      if (role === 'driver' && !Object.hasOwn(VEHICLES, vehicle)) fail('Vehicle chuno');
      if (users.size >= 1000) fail('Server full hai');
      const t = randomUUID();
      users.set(t, { name: clean, role, vehicle: role === 'driver' ? vehicle : undefined, seen: Date.now() });
      return enter(t);
    });

    on('resume', ({ token: t }) => (users.has(t) ? enter(t) : fail('Session expired')));

    on('estimate', ({ pickup, drop }) => {
      if (!isPoint(pickup) || !isPoint(drop)) fail('Location galat hai');
      return { options: estimate(pickup, drop) };
    });

    on('request', ({ pickup, drop, vehicle }) => {
      if (me().role !== 'rider') fail('Sirf rider ride book kar sakta hai');
      if (activeRide(token)) fail('Ek ride already chal rahi hai');
      if (!isPoint(pickup) || !isPoint(drop)) fail('Location galat hai');
      if (!Object.hasOwn(VEHICLES, vehicle)) fail('Vehicle chuno');
      const quote = estimate(pickup, drop)[vehicle];
      if (quote.km < 0.2 || quote.km > 100) fail('Distance 0.2 se 100 km ke beech rakho');
      const ride = {
        id: randomUUID(),
        rider: token,
        driver: null,
        vehicle,
        status: 'searching',
        otp: String(randomInt(1000, 10000)),
        otpTries: 0,
        pickup: { lat: pickup.lat, lng: pickup.lng, label: cleanText(pickup.label, 60) },
        drop: { lat: drop.lat, lng: drop.lng, label: cleanText(drop.label, 60) },
        fare: quote.fare,
        km: quote.km,
      };
      rides.set(ride.id, ride);
      if (botDelayMs >= 0) ride.timer = setTimeout(() => startBot(ride), botDelayMs);
      publish(ride);
      refreshDrivers();
    });

    on('accept', ({ id }) => {
      const u = me();
      if (u.role !== 'driver') fail('Sirf driver accept kar sakta hai');
      if (activeRide(token)) fail('Pehle current ride khatam karo');
      const ride = rides.get(id);
      if (!ride || ride.status !== 'searching' || ride.vehicle !== u.vehicle) fail('Ride available nahi hai');
      clearTimeout(ride.timer);
      ride.driver = token;
      ride.status = 'accepted';
      publish(ride);
      refreshDrivers();
    });

    const driving = (status) => {
      const ride = activeRide(token);
      if (!ride || ride.driver !== token || ride.status !== status) fail('Abhi ye action allowed nahi hai');
      return ride;
    };

    on('arrived', () => {
      const ride = driving('accepted');
      ride.status = 'arrived';
      publish(ride);
    });

    on('start', ({ otp }) => {
      const ride = driving('arrived');
      if (ride.otpTries >= 5) fail('OTP attempts khatam, ride cancel karo');
      if (otp !== ride.otp) {
        ride.otpTries++;
        fail('Galat OTP');
      }
      ride.status = 'ongoing';
      publish(ride);
    });

    on('complete', () => finish(driving('ongoing'), 'completed'));

    on('location', ({ lat, lng }) => {
      const ride = activeRide(token);
      if (!ride || ride.driver !== token || !isPoint({ lat, lng })) return;
      ride.driverPos = { lat, lng };
      publish(ride);
    });

    on('cancel', () => {
      const ride = activeRide(token) ?? fail('Koi active ride nahi hai');
      if (ride.status === 'ongoing') fail('Chalti ride cancel nahi ho sakti');
      finish(ride, 'cancelled');
    });
  });

  // Drop idle sessions so memory does not grow forever.
  const sweep = setInterval(() => {
    for (const [t, u] of users) {
      if (Date.now() - u.seen > SESSION_TTL && !io.sockets.adapter.rooms.has(room(t))) {
        const ride = activeRide(t);
        if (ride) finish(ride, 'cancelled');
        users.delete(t);
      }
    }
  }, 10 * 60 * 1000);
  sweep.unref();

  server.on('close', () => {
    clearInterval(sweep);
    for (const r of rides.values()) {
      clearTimeout(r.timer);
      clearInterval(r.timer);
    }
  });

  return { app, server, io };
}
