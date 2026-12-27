/** "content://.../tree/primary%3ADocuments%2FReceipts" -> "Documents/Receipts" (for messages). */
export function folderName(uri) {
  try {
    const id = decodeURIComponent(String(uri).split('/tree/')[1].split('/')[0]);
    return id.slice(id.indexOf(':') + 1).replace(/\/+$/, '') || 'your phone';
  } catch {
    return 'the folder you chose';
  }
}

/**
 * Writes a file into the folder the user chose, asking for the folder only when there is none yet or
 * the saved one stopped working (deleted, or access removed in the phone's settings).
 * `writers` are different ways to write the same file, tried in order: phones differ in which one their
 * storage accepts. A write counts only when the file really has content afterwards.
 * Returns the folder's name, or null when the user cancelled.
 */
export async function saveInChosenFolder({ getFolder, setFolder, pickFolder, createFile, writers, sizeOf, deleteFile }) {
  const saved = await getFolder();
  let folder = saved;
  let target = null;
  if (folder) {
    try {
      target = await createFile(folder);
    } catch {
      await setFolder(null);
    }
  }
  if (!target) {
    folder = await pickFolder();
    if (!folder) return null;
    try {
      target = await createFile(folder);
    } catch (err) {
      throw new Error("Couldn't save in that folder. Please try again and choose another one, such as Documents.", { cause: err });
    }
    await setFolder(folder);
  }
  const reasons = [];
  for (const write of writers) {
    try {
      await write(target);
      if ((await sizeOf(target)) > 0) return folderName(folder);
      reasons.push('the file stayed empty');
    } catch (err) {
      reasons.push(String(err?.message || err));
    }
  }
  try {
    await deleteFile(target); // never leave an empty file behind
  } catch {
    /* the phone refused; nothing more to do */
  }
  await setFolder(null); // so the next try can choose another folder
  // The phone's own reason is shown, because it is the only trace of what went wrong.
  throw new Error(`Couldn't save in ${folderName(folder)}. Try again and choose another folder. (${[...new Set(reasons)].join(' / ').slice(0, 220)})`);
}
