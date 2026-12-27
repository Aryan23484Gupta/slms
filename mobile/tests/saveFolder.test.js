import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { folderName, rootReason, saveInChosenFolder } from '../src/lib/saveFolder.js';

const DOCS = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments';
const OTHER = 'content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FFees';

/** A phone with one saved folder; `gone` lists folders that can no longer be written to. */
function phone({ saved = null, picks = [], gone = [], broken = null } = {}) {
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
      if (broken) throw new Error(broken);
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

  test("a failed save shows the phone's reason and lets the user pick another folder", async () => {
    const p = phone({ saved: DOCS, broken: "Call to function 'X.open' has been rejected.\n→ Caused by: No space left" });
    await assert.rejects(saveInChosenFolder(p), /Documents.*\(No space left\)$/);
    assert.equal(p.state.saved, null);
    assert.equal(rootReason(new Error('plain')), 'plain');
  });

  test("saving never deletes anything in the user's folder", () => {
    for (const name of ['files.js', 'saveFolder.js']) {
      const source = readFileSync(new URL(`../src/lib/${name}`, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /\.delete\(\)|deleteAsync\(|deleteFile/, name);
    }
  });

  test('folder names shown to the user', () => {
    assert.equal(folderName(DOCS), 'Documents');
    assert.equal(folderName('content://com.android.externalstorage.documents/tree/1A2B-3C4D%3A'), 'your phone');
    assert.equal(folderName('garbage'), 'the folder you chose');
  });
});
