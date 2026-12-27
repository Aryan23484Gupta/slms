import { SelectField, TextField } from './ui';
import { ID_TYPES } from '../lib/idTypes';

const OPTIONS = [{ value: '', label: 'No ID' }, ...ID_TYPES];

/** Optional ID: a type (Aadhaar, PAN...) and, once a type is chosen, its number. onChange gets { idType, studentId }. */
export function IdFields({ idType, studentId, onChange, errors = {} }) {
  const showNumber = Boolean(idType || studentId);
  return (
    <>
      <SelectField
        label="ID type (optional)"
        title="Choose an ID type"
        value={idType || ''}
        options={OPTIONS}
        onChange={(value) => onChange({ idType: value, studentId: value ? studentId || '' : '' })}
        error={errors.idType}
      />
      {showNumber ? (
        <TextField
          label="ID number (optional)"
          value={studentId}
          onChangeText={(value) => onChange({ idType: idType || '', studentId: value })}
          error={errors.studentId}
          keyboardType={idType === 'aadhaar' ? 'number-pad' : 'default'}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={50}
          hint={idType === 'aadhaar' ? 'You can enter only the last 4 digits' : undefined}
        />
      ) : null}
    </>
  );
}
