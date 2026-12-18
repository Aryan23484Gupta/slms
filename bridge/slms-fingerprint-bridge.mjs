#!/usr/bin/env node
/**
 * SLMS fingerprint bridge (option 2: LAN devices).
 *
 * Runs on a PC in the library, on the same network as the eSSL / ZKTeco fingerprint machine. Every
 * `pollSeconds` it reads the attendance log from each device over the ZK protocol (port 4370) and
 * uploads new punches to SLMS, which turns them into check-ins / check-outs with the same rules as QR.
 * Uploads are idempotent on the server, so a punch sent twice is only counted once.
 *
 *   npm install
 *   copy config.example.json config.json   (fill in the server, device IP, serial number and bridge key)
 *   npm run test-connection                 (one round, prints what happened)
 *   npm start                               (keeps running; see README for starting with Windows)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { batches, pendingPunches } from './lib.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const once = args.has('--once');
const verbose = args.has('--verbose');
const configPath = process.env.SLMS_BRIDGE_CONFIG || path.join(dir, 'config.json');
const statePath = path.join(dir, 'state.json');

function log(...a) {
  console.log(new Date().toLocaleString(), ...a);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const config = readJson(configPath, null);
if (!config?.server || !Array.isArray(config.devices) || !config.devices.length) {
  console.error(`Missing or invalid ${configPath}. Copy config.example.json to config.json and fill it in.`);
  process.exit(1);
}
const server = String(config.server).replace(/\/+$/, '');
const pollMs = Math.max(10, Number(config.pollSeconds) || 30) * 1000;
const state = readJson(statePath, {});

async function api(device, method, url, body) {
  const res = await fetch(`${server}/api/biometric${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Device-Serial': device.serialNumber, Authorization: `Bearer ${device.bridgeKey}` },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${data.message || res.statusText}`);
  return data.data;
}

async function readDevice(device) {
  const { default: ZKLib } = await import('node-zklib');
  const zk = new ZKLib(device.ip, Number(device.port) || 4370, 10_000, 4000);
  try {
    await zk.createSocket();
    const info = await zk.getInfo().catch(() => null);
    const logs = await zk.getAttendances();
    return { info, records: logs?.data || [] };
  } finally {
    await zk.disconnect().catch(() => {});
  }
}

async function syncDevice(device) {
  const key = device.serialNumber;
  const { info, records } = await readDevice(device);
  const fresh = pendingPunches(records, state[key]?.lastUploaded);
  if (verbose) log(`${device.name}: ${records.length} punches on the device, ${fresh.length} new`);
  let totals = {};
  for (const chunk of batches(fresh)) {
    const result = await api(device, 'POST', '/bridge/punches', { punches: chunk, deviceInfo: info ? { users: info.userCounts, logs: info.logCounts } : undefined });
    for (const [k, v] of Object.entries(result)) if (typeof v === 'number') totals[k] = (totals[k] || 0) + v;
    state[key] = { lastUploaded: chunk.at(-1).time, at: new Date().toISOString() };
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
  }
  if (fresh.length) log(`${device.name}: uploaded ${fresh.length} punches`, JSON.stringify(totals));
}

async function round() {
  for (const device of config.devices) {
    try {
      await syncDevice(device);
    } catch (err) {
      log(`${device.name || device.ip}: ${err.message}`);
    }
  }
}

async function main() {
  for (const device of config.devices) {
    try {
      const ping = await api(device, 'GET', '/bridge/ping');
      log(`Connected to SLMS for ${ping.library?.name} (${device.name}). Fingerprint attendance is ${ping.enabled ? 'ON' : 'OFF - turn it on in Attendance > Fingerprint'}.`);
    } catch (err) {
      log(`${device.name}: SLMS refused the bridge key or serial number: ${err.message}`);
    }
  }
  await round();
  if (once) return;
  setInterval(round, pollMs);
}

main();
