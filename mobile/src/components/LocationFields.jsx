import { useMemo } from 'react';
import { useFetch } from '../hooks/useFetch';
import { SelectField } from './ui';

/** State + district pickers backed by the shared location list. */
export function LocationFields({ stateId, cityId, onChange, errors = {}, required, disabled }) {
  const states = useFetch('/locations/states');
  const cities = useFetch(stateId ? `/locations/cities/${stateId}` : null);
  const stateOptions = useMemo(() => (states.data || []).map((s) => ({ value: s._id, label: s.name, keywords: (s.aliases || []).join(' ') })), [states.data]);
  const cityOptions = useMemo(() => (cities.data || []).map((c) => ({ value: c._id, label: c.name })), [cities.data]);
  return (
    <>
      <SelectField label="State" required={required} value={stateId} options={stateOptions} onChange={(v) => onChange({ stateId: v, cityId: '' })} searchable disabled={disabled} loading={states.loading && !states.data} error={errors.stateId} />
      <SelectField label="District / City" required={required} value={cityId} options={cityOptions} onChange={(v) => onChange({ cityId: v })} searchable disabled={disabled || !stateId} loading={cities.loading && !cities.data} error={errors.cityId} />
    </>
  );
}
