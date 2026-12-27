import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { folderName, saveInChosenFolder } from '../src/lib/saveFolder.js';

const DOCS = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments';
const OTHER = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FFees';

/** A phone with one saved folder; `gone` lists folders that can no longer be written to. */
function phone({ saved = null, picks = [], gone = [], broken = [], empty = [] } = {}) {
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
    writers: [0, 1].map((n) => async (t) => {
      if (broken.includes(n)) throw new Error(`writer ${n} refused`);
      if (!empty.includes(n)) state.written = t;
    }),
    sizeOf: async (t) => (state.written === t ? 10 : 0),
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

  test('when the phone refuses the first way of writing, the second is used', async () => {
    assert.equal(await saveInChosenFolder(phone({ saved: DOCS, broken: [0] })), 'Documents');
    assert.equal(await saveInChosenFolder(phone({ saved: DOCS, empty: [0] })), 'Documents', 'an empty file is not a success');
  });

  test('a failed save shows the reason, leaves no empty file and lets the user pick another folder', async () => {
    const p = phone({ saved: DOCS, broken: [0, 1], picks: [OTHER] });
    await assert.rejects(saveInChosenFolder(p), /Documents.*writer 0 refused \/ writer 1 refused/);
    assert.deepEqual(p.state.files, []);
    assert.equal(p.state.saved, null);
  });

  test('folder names shown to the user', () => {
    assert.equal(folderName(DOCS), 'Documents');
    assert.equal(folderName('content://com.android.externalstorage.documents/tree/1A2B-3C4D%3A'), 'your phone');
    assert.equal(folderName('garbage'), 'the folder you chose');
  });
});
