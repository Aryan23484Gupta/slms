import { City, Country, State } from '../models/index.js';
import { isObjectId, searchRegex, sendSuccess } from '../utils/http.js';

const cache = (res) => res.set('Cache-Control', 'public, max-age=3600');

export async function listCountries(req, res) {
  const countries = await Country.find({ isActive: true }).sort({ name: 1 }).select('code name phoneCode').lean();
  cache(res);
  return sendSuccess(res, countries);
}

export async function listStates(req, res) {
  const key = String(req.query.country || 'IN');
  const country = isObjectId(key) ? await Country.findById(key) : await Country.findOne({ code: key.toUpperCase() });
  if (!country) return sendSuccess(res, []);
  const states = await State.find({ country: country._id, isActive: true }).sort({ name: 1 }).select('name code type aliases').lean();
  // An empty result can become stale after the location seeder runs. Keep it
  // out of browser caches so newly seeded states appear immediately.
  if (states.length) cache(res);
  else res.set('Cache-Control', 'no-store');
  return sendSuccess(res, states);
}

export async function listCities(req, res) {
  const filter = { state: req.params.stateId, isActive: true };
  if (req.query.search) filter.name = searchRegex(req.query.search);
  const cities = await City.find(filter).sort({ name: 1 }).select('name type').lean();
  cache(res);
  return sendSuccess(res, cities);
}
