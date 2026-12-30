import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

for (const service of ['quark', 'uc']) {
  test(service + ' binds only an explicit account ID from the authenticated profile', async () => {
    const {manifest, files} = JSON.parse(readFileSync(new URL('../plugins/cloud-' + service + '.ycplugin', import.meta.url)));
    let data;
    const host = {
      http: {get: async url => ({status: 200, body: JSON.stringify({
        success: true, code: 0, data: url.includes('/account/info') ? data : {member_type: 'NORMAL'},
      })})},
      cookie: {get: () => ({__pus: 'fixture'})},
      error: (code, message) => Object.assign(new Error(message), {code}),
    };
    const context = vm.createContext({host}, {codeGeneration: {strings: false, wasm: false}});
    vm.runInContext(files[manifest.entry].replace('export default', 'globalThis.api ='), context, {timeout: 1000});
    const profile = async fields => {
      data = {nickname: 'same', mobile: 'same', ...fields};
      const result = await context.api.accountProfile();
      assert.equal(result.loggedIn, true);
      return result.id || '';
    };
    assert.equal(await profile({uid: '900719925474099312'}), '900719925474099312');
    assert.equal(await profile({user_id: 42}), '42');
    assert.equal(await profile({userId: 'other'}), 'other');
    assert.equal(await profile({uid: 9007199254740992}), '');
    assert.equal(await profile({}), '');
  });
}
