import { Input, Select } from './ui/index.js';
import { ID_TYPES } from '../utils/constants.js';

/** Optional ID: a type (Aadhaar, PAN...) and, once a type is chosen, its number. onChange gets { idType, studentId }. */
export default function IdFields({ idType, studentId, onChange, errors = {} }) {
  const showNumber = Boolean(idType || studentId);
  return (
    <>
      <Select
        label="ID type (optional)"
        value={idType || ''}
        onChange={(e) => onChange({ idType: e.target.value, studentId: e.target.value ? studentId || '' : '' })}
        placeholder="No ID"
        options={ID_TYPES}
        error={errors.idType}
      />
      {showNumber && (
        <Input
          label="ID number (optional)"
          value={studentId || ''}
          onChange={(e) => onChange({ idType: idType || '', studentId: e.target.value })}
          error={errors.studentId}
          maxLength={50}
          autoComplete="off"
          hint={idType === 'aadhaar' ? 'You can enter only the last 4 digits' : undefined}
        />
      )}
    </>
  );
}
