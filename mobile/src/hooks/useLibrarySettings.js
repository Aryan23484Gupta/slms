import { useState } from 'react';
import api, { getErrorMessage, getFieldErrors } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useFetch } from '../hooks/useFetch';

/** Loads the signed-in librarian's library and saves changes to it (owner only; the server checks). */
export function useLibrarySettings() {
  const toast = useToast();
  const { updateLibrary } = useAuth();
  const query = useFetch('/libraries/mine');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const library = query.data;
  const save = async (body) => {
    setSaving(true);
    setErrors({});
    try {
      const { data } = await api.put(`/libraries/${library._id}`, body);
      toast.success(data.message);
      query.setBody((b) => ({ ...b, data: { ...b.data, ...data.data } }));
      updateLibrary?.(data.data);
      return true;
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { ...query, library, readOnly: library?.isOwner === false, save, saving, errors };
}
