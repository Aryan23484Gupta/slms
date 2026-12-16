/**
 * Usage:
 *   npm run seed          -> countries, all Indian states/UTs + districts, platform admin (from ADMIN_* env vars)
 *   npm run seed:demo     -> the above + clearly-labelled demo libraries, students and history for evaluation
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { City, Country, State, User } from '../models/index.js';
import { seedDemo } from './demo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const locationsFile = path.join(here, 'data', 'india-locations.json');

function readLocationData() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(locationsFile, 'utf8'));
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'contains invalid JSON' : 'could not be read';
    throw new Error(`Location data ${reason}. Check that server/seeders/data/india-locations.json is included in the deployment.`);
  }
  if (data?.country?.code !== 'IN' || !Array.isArray(data.states) || !data.states.length || data.states.some((s) => !s.code || !s.name || !Array.isArray(s.districts))) {
    throw new Error('Location data has an invalid structure. Check server/seeders/data/india-locations.json.');
  }
  return data;
}

export async function seedLocations() {
  const data = readLocationData();
  const country = await Country.findOneAndUpdate(
    { code: data.country.code },
    { $set: { name: data.country.name, phoneCode: data.country.phoneCode, isActive: true } },
    { upsert: true, returnDocument: 'after' },
  );
  let districts = 0;
  for (const s of data.states) {
    // Match on current name or a former name (e.g. Kerala -> Keralam) so re-seeding renames instead of duplicating.
    let state = await State.findOne({ country: country._id, name: { $in: [s.name, ...s.aliases] } });
    if (!state) state = new State({ country: country._id, name: s.name });
    Object.assign(state, { name: s.name, code: s.code, type: s.type, aliases: s.aliases, isActive: true });
    await state.save();
    await City.bulkWrite(
      s.districts.map((name) => ({
        updateOne: { filter: { state: state._id, name }, update: { $set: { type: 'district', isActive: true } }, upsert: true },
      })),
      { ordered: false },
    );
    districts += s.districts.length;
  }
  console.log(`Locations: ${data.country.name}, ${data.states.length} states/UTs, ${districts} districts (source: ${data.source.dataset}, ${data.source.licence})`);
  return country;
}

export async function seedAdmin() {
  const { name, email, password, mobile } = config.admin;
  if (!email || !password) {
    console.log('Admin: skipped (set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env to create the platform admin)');
    return null;
  }
  if (config.isProd && /^change-?me/i.test(password)) {
    console.log('Admin: skipped - ADMIN_PASSWORD still has the example value. Set a strong password in server/.env and run the seed again.');
    return null;
  }
  // The platform admin can approve or suspend every library, so production needs a long password.
  if (config.isProd && (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
    console.log('Admin: skipped - in production ADMIN_PASSWORD must be at least 12 characters with letters and numbers.');
    return null;
  }
  const admins = await User.find({ role: 'admin' }).select('+password').sort({ createdAt: 1 });
  let existing = admins.find((admin) => admin.email === email.trim().toLowerCase());

  // A single existing admin is the account managed by this seed configuration.
  // This also lets operators rotate its email/password through server/.env.
  if (!existing && admins.length === 1) existing = admins[0];
  if (!existing && admins.length > 1) {
    throw new Error('Multiple admin accounts exist. Set ADMIN_EMAIL to an existing admin before syncing credentials.');
  }

  if (existing) {
    const passwordMatches = await existing.comparePassword(password);
    const changed = existing.email !== email.trim().toLowerCase() || existing.name !== name || existing.mobile !== mobile || !passwordMatches;
    if (changed) {
      existing.email = email;
      existing.name = name;
      existing.mobile = mobile;
      if (!passwordMatches) {
        existing.password = password;
        existing.tokenVersion = (existing.tokenVersion || 0) + 1; // sign out sessions made with the old password
      }
      await existing.save();
      console.log('Admin: synced configured email and password');
    } else {
      console.log('Admin: configured account is already up to date');
    }
    return existing;
  }
  const admin = await User.create({ role: 'admin', name, email, mobile, password });
  console.log(`Admin: created ${email}`);
  return admin;
}

async function run() {
  const args = process.argv.slice(2);
  await connectDB();
  await seedLocations();
  await seedAdmin();
  if (args.includes('--demo')) {
    // Demo accounts share a published password: never create them in a production database by accident.
    if (config.isProd && process.env.ALLOW_DEMO_SEED !== 'true') {
      throw new Error('Refusing to seed demo data with NODE_ENV=production. Set ALLOW_DEMO_SEED=true only for a throwaway staging database.');
    }
    await seedDemo();
  }
  await disconnectDB();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(async (err) => {
    console.error('Seeding failed:', err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}
