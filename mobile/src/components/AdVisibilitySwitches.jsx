import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../api/client';
import { useToast } from '../context/ToastContext';
import { Toggle } from './ui';

const switchesOf = (lib) => ({ students: lib?.adVisibility?.students !== false, librarians: lib?.adVisibility?.librarians !== false });

/** Admin's Student ads / Librarian ads switches for ONE library. Each switch saves at once. */
export function AdVisibilitySwitches({ lib, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState(switchesOf(lib));
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(switchesOf(lib)), [lib]);
  const flip = async (key, on) => {
    const before = value;
    setValue((v) => ({ ...v, [key]: on }));
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/libraries/${lib._id}/ads`, key === 'students' ? { studentAds: on } : { librarianAds: on });
      setValue(switchesOf(data.data));
      toast.success(`${key === 'students' ? 'Student' : 'Librarian'} ads turned ${on ? 'on' : 'off'}`);
      onSaved?.();
    } catch (err) {
      setValue(before);
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.wrap}>
      <Toggle label="Student ads" description="Off hides every ad from this library's students." value={value.students} disabled={busy} onValueChange={(v) => flip('students', v)} />
      <Toggle label="Librarian ads" description="Off hides ads from this library's librarians. An active ad-free plan hides them too." value={value.librarians} disabled={busy} onValueChange={(v) => flip('librarians', v)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, marginTop: 10 },
});
