import { useEffect, useState } from 'react';
import api from '../services/api.js';
import { SearchableSelect } from './ui/index.js';

let statesCache = null;
const citiesCache = new Map();

/** Country -> State/UT -> City/District cascading selects backed by /api/locations. */
export default function LocationSelector({ stateId, cityId, onChange, errors = {}, required = false, showCountry = true, cityOptional = false, className = 'grid gap-4 sm:grid-cols-3' }) {
  const [states, setStates] = useState(statesCache || []);
  const [cities, setCities] = useState(citiesCache.get(stateId) || []);
  const [loadingStates, setLoadingStates] = useState(!statesCache?.length);
  const [loadingCities, setLoadingCities] = useState(false);
  const [error, setError] = useState('');

  const loadStates = () => {
    setLoadingStates(true);
    setError('');
    api
      .get('/locations/states', { params: { country: 'IN' }, headers: { 'Cache-Control': 'no-cache' } })
      .then(({ data }) => {
        const result = Array.isArray(data.data) ? data.data : [];
        statesCache = result;
        setStates(result);
      })
      .catch(() => setError('Could not load states. Check your connection and try again.'))
      .finally(() => setLoadingStates(false));
  };

  useEffect(() => {
    if (statesCache?.length) return;
    loadStates();
  }, []);

  useEffect(() => {
    if (!stateId) {
      setCities([]);
      return;
    }
    if (citiesCache.has(stateId)) {
      setCities(citiesCache.get(stateId));
      return;
    }
    setLoadingCities(true);
    api
      .get(`/locations/cities/${stateId}`)
      .then(({ data }) => {
        citiesCache.set(stateId, data.data);
        setCities(data.data);
      })
      .catch(() => setError('Could not load cities/districts.'))
      .finally(() => setLoadingCities(false));
  }, [stateId]);

  const stateOptions = states.map((s) => ({ value: s._id, label: s.name, sublabel: s.type === 'union_territory' ? 'Union Territory' : undefined, keywords: s.aliases }));
  const cityOptions = cities.map((c) => ({ value: c._id, label: c.name }));

  return (
    <div className={className}>
      {showCountry && (
        <div>
          <span className="label">Country</span>
          <div className="control bg-slate-50 text-slate-700">India</div>
        </div>
      )}
      <div>
        <SearchableSelect
          label="State / Union Territory"
          options={stateOptions}
          value={stateId}
          onChange={(v) => onChange({ stateId: v, cityId: '' })}
          placeholder={loadingStates ? 'Loading states...' : 'Select state'}
          searchPlaceholder="Search states"
          emptyText={states.length ? 'No states match your search.' : 'No states are available. Check that location data has been seeded.'}
          disabled={loadingStates}
          loading={loadingStates}
          error={errors.stateId || error}
          required={required}
        />
        {(error || (!states.length && !loadingStates)) && (
          <button type="button" onClick={loadStates} disabled={loadingStates} className="mt-1 text-left text-sm font-medium text-primary hover:underline disabled:opacity-50">
            {loadingStates ? 'Loading states...' : 'Try loading states again'}
          </button>
        )}
      </div>
      <SearchableSelect
        label={cityOptional ? 'City / District (optional)' : 'City / District'}
        options={cityOptions}
        value={cityId}
        onChange={(v) => onChange({ stateId, cityId: v })}
        placeholder={stateId ? (loadingCities ? 'Loading...' : cityOptional ? 'All districts' : 'Select district') : 'Select a state first'}
        searchPlaceholder="Search districts"
        disabled={!stateId}
        loading={loadingCities}
        error={errors.cityId}
        required={required && !cityOptional}
        allowClear={cityOptional}
      />
    </div>
  );
}
