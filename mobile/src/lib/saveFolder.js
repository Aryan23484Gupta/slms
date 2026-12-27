/** "content://.../tree/primary%3ADocuments%2FReceipts" -> "Documents/Receipts" (for messages). */
export function folderName(uri) {
  try {
    const id = decodeURIComponent(String(uri).split('/tree/')[1].split('/')[0]);
    return id.slice(id.indexOf(':') + 1).replace(/\/+$/, '') || 'your phone';
  } catch {
    return 'the folder you chose';
  }
}

/** The phone's own reason: the last "Caused by" of a native error, without the wrapping around it. */
export const rootReason = (err) => String(err?.message || err).split('Caused by:').pop().trim().slice(0, 160);

/**
 * Writes a file into the folder the user chose, asking for the folder only when there is none yet or
 * the saved one stopped working (deleted, or access removed in the phone's settings).
 * Nothing is ever deleted: a failed save may leave an empty file, because on some phones deleting that
 * file would hit the user's whole folder.
 * Returns the folder's name, or null when the user cancelled.
 */
export async function saveInChosenFolder({ getFolder, setFolder, pickFolder, createFile, writeFile }) {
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
  try {
    await writeFile(target);
  } catch (err) {
    await setFolder(null); // so the next try can choose another folder
    // The phone's own reason is shown, because it is the only trace of what went wrong.
    throw new Error(`Couldn't save in ${folderName(folder)}. Use Share for now, or try another folder. (${rootReason(err)})`, { cause: err });
  }
  return folderName(folder);
}
