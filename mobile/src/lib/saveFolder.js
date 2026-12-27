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
 * Returns the folder's name, or null when the user cancelled.
 */
export async function saveInChosenFolder({ getFolder, setFolder, pickFolder, createFile, writeFile, deleteFile }) {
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
    await Promise.resolve(deleteFile(target)).catch(() => {}); // never leave an empty file behind
    throw new Error("Couldn't save the file. Check that your phone has free space and try again.", { cause: err });
  }
  return folderName(folder);
}
