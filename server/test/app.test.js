import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io as connect } from 'socket.io-client';
import { createApp } from '../app.js';
import { estimate, moveTowards, cleanText } from '../core.js';

const pickup = { lat: 28.6315, lng: 77.2167 };
const drop = { lat: 28.6129, lng: 77.2295 };
const sockets = [];
const servers = [];

after(() => {
  sockets.forEach((s) => s.close());
  servers.forEach((s) => s.io.close());
});

async function start(options) {
  const instance = createApp(options);
  servers.push(instance);
  instance.server.listen(0);
  await once(instance.server, 'listening');
  return `http://localhost:${instance.server.address().port}`;
}

async function client(url) {
  const s = connect(url, { transports: ['websocket'] });
  sockets.push(s);
  s.rides = [];
  s.on('ride', (r) => s.rides.push(r));
  await once(s, 'connect');
  return s;
}

const send = (s, event, data = {}) => s.timeout(2000).emitWithAck(event, data);

test('helpers', () => {
  const q = estimate(pickup, drop);
  assert.ok(q.bike.fare < q.auto.fare && q.auto.fare < q.cab.fare);
  assert.deepEqual(moveTowards(pickup, drop, 100), drop);
  assert.equal(cleanText('<b>Ravi</b>'), 'bRavi/b');
});

test('full ride: request, accept, OTP, complete', async () => {
  const url = await start({ botDelayMs: -1 });
  const rider = await client(url);
  const driver = await client(url);
  await send(rider, 'join', { name: 'Asha', role: 'rider' });
  await send(driver, 'join', { name: 'Ravi', role: 'driver', vehicle: 'auto' });

  await send(rider, 'request', { pickup, drop, vehicle: 'auto' });
  const { id, otp } = rider.rides.at(-1);
  assert.match(otp, /^\d{4}$/);

  await send(driver, 'accept', { id });
  assert.equal(driver.rides.at(-1).otp, undefined, 'driver must not see OTP');
  await send(driver, 'arrived');
  assert.ok((await send(driver, 'start', { otp: 'xxxx' })).error);
  await send(driver, 'start', { otp });
  assert.ok((await send(rider, 'cancel')).error);
  await send(driver, 'complete');
  assert.equal(rider.rides.at(-1).status, 'completed');
});

test('bad input and wrong roles are rejected', async () => {
  const url = await start({ botDelayMs: -1 });
  const s = await client(url);
  assert.ok((await send(s, 'request', { pickup, drop, vehicle: 'cab' })).error);
  assert.ok((await send(s, 'join', { name: '', role: 'rider' })).error);
  assert.ok((await send(s, 'join', { name: 'A', role: 'driver', vehicle: '__proto__' })).error);
  await send(s, 'join', { name: 'A', role: 'rider' });
  assert.ok((await send(s, 'request', { pickup: { lat: 999, lng: 0 }, drop, vehicle: 'cab' })).error);
  assert.ok((await send(s, 'accept', { id: 'nope' })).error);
});

test('demo driver finishes a ride on its own', async () => {
  const url = await start({ botDelayMs: 10, tickMs: 5 });
  const rider = await client(url);
  await send(rider, 'join', { name: 'Solo', role: 'rider' });
  await send(rider, 'request', { pickup, drop, vehicle: 'bike' });
  while (rider.rides.at(-1)?.status !== 'completed') await once(rider, 'ride');
  assert.ok(rider.rides.some((r) => r.isBot && r.status === 'ongoing'));
});
