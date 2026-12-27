import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { folderName, saveInChosenFolder } from '../src/lib/saveFolder.js';

const DOCS = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments';
const OTHER = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FFees';

/** A phone with one saved folder; `gone` lists folders that can no longer be written to. */
function phone({ saved = null, picks = [], gone = [], full = false } = {}) {
  const state = { saved, asked: 0, files: [] };
  const queue = [...picks];
  return {
    state,
    getFolder: async () => state.saved,
    setFolder: async (f) => {
      state.saved = f;
    },
    pickFolder: async () => {
      state.asked += 1;
      return queue.shift() ?? null;
    },
    createFile: async (f) => {
      if (gone.includes(f)) throw new Error("isn't writable");
      state.files.push(`${f}/file`);
      return `${f}/file`;
    },
    writeFile: async () => {
      if (full) throw new Error('ENOSPC');
    },
    deleteFile: async (t) => {
      state.files = state.files.filter((x) => x !== t);
    },
  };
}

describe('saving downloads to the phone', () => {
  test('asks for a folder the first time only', async () => {
    const p = phone({ picks: [DOCS] });
    assert.equal(await saveInChosenFolder(p), 'Documents');
    assert.equal(await saveInChosenFolder(p), 'Documents');
    assert.equal(p.state.asked, 1);
    assert.equal(p.state.files.length, 2);
  });

  test('cancelling the folder picker saves nothing and asks again next time', async () => {
    const p = phone({ picks: [] });
    assert.equal(await saveInChosenFolder(p), null);
    assert.equal(p.state.saved, null);
    assert.deepEqual(p.state.files, []);
  });

  test('a deleted folder or removed access asks for a new folder', async () => {
    const p = phone({ saved: DOCS, gone: [DOCS], picks: [OTHER] });
    assert.equal(await saveInChosenFolder(p), 'Documents/Fees');
    assert.equal(p.state.saved, OTHER);
  });

  test('a folder that cannot be written to is not remembered', async () => {
    const p = phone({ picks: [DOCS], gone: [DOCS] });
    await assert.rejects(saveInChosenFolder(p), /choose another one/);
    assert.equal(p.state.saved, null);
  });

  test('a failed write leaves no empty file behind', async () => {
    const p = phone({ saved: DOCS, full: true });
    await assert.rejects(saveInChosenFolder(p), /free space/);
    assert.deepEqual(p.state.files, []);
    assert.equal(p.state.saved, DOCS);
  });

  test('folder names shown to the user', () => {
    assert.equal(folderName(DOCS), 'Documents');
    assert.equal(folderName('content://com.android.externalstorage.documents/tree/1A2B-3C4D%3A'), 'your phone');
    assert.equal(folderName('garbage'), 'the folder you chose');
  });
});
