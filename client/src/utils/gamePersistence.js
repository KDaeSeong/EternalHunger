import outcomes from '../../../shared/gameRecordResults.cjs';

// Each tab edits the revision it actually read. Listing slots is not a load.
const slotPath = /^\/game-saves\/([a-z0-9_-]+)\/([a-z0-9_-]+)$/;
const detailPath = /^\/game-saves\/[a-f\d]{24}(?:\?|$)/i;
const uploads = '/game-saves/hunger-games/workspace/uploads';
const workspace = '/game-saves/hunger-games/workspace';

export function createGamePersistence({ request, capture, current, confirmReplace }) {
  const versions = new Map();

  return async function gameRequest(method, url, data, options) {
    const record = method === 'POST' && /^\/game-records\/([a-z0-9_-]+)$/.exec(url);
    if (record) {
      const outcome = outcomes.recordOutcome(record[1], data?.result, data?.resultDetail);
      return request(method, url, { receiptOnly: true, ...data, ...outcome }, options);
    }
    const direct = method === 'PUT' && slotPath.test(url);
    const begin = method === 'POST' && url === uploads;
    const finish = method === 'POST' && url.startsWith(uploads + '/') && url.endsWith('/complete');
    const detail = method === 'GET' && detailPath.test(url);
    const remove = method === 'DELETE' && detailPath.test(url);
    if (!direct && !begin && !finish && !detail && !remove) return request(method, url, data, options);

    const session = capture();
    const prefix = JSON.stringify([session.scope, session.revision]) + ':';
    const key = prefix + (begin || finish ? workspace : url);
    const expected = data?.baseRevision ?? versions.get(key)?.revision ?? '';
    // A successful write only needs its revision and summary. Leave reads and
    // upload parts intact. A caller can still request a full echo with receiptOnly: false.
    const submit = (revision) => {
      if (direct) return request(method, url, { receiptOnly: true, ...data, baseRevision: revision }, options);
      return request(method, url, begin ? { ...data, baseRevision: revision } : data, options);
    };
    let response;
    try {
      response = await submit(expected);
    } catch (error) {
      const existing = error.response?.data?.current;
      // After a fresh page load there is no base. Only an explicit choice may
      // replace that exact version. A second change during the prompt still fails.
      if (!(direct || begin) || expected || error.code !== 'SAVE_CONFLICT' || !existing?.revision
        || !current(session) || !confirmReplace(existing) || !current(session)) throw error;
      response = await submit(existing.revision);
    }
    if (!current(session)) return response;
    const save = (options?.returnFullResponse ? response?.data : response)?.save;
    if (remove) {
      for (const [path, entry] of versions) {
        if (path.startsWith(prefix) && entry.id === url.split('/')[2]) versions.delete(path);
      }
    } else if (save?.revision && save.gameSlug && save.slotKey) {
      const path = prefix + '/game-saves/' + save.gameSlug + '/' + save.slotKey;
      const remember = () => {
        if (current(session)) versions.set(path, { id: save.id, revision: save.revision });
      };
      if (detail && options?.deferSaveRevision) return { ...response, acceptRevision: remember };
      remember();
    }
    return response;
  };
}
