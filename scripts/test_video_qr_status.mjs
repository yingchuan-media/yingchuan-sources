import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

// Run only the status branches. No plugin startup, QR generation, host or transport.
function source(name) {
  const path = new URL('../plugins/' + name + '.ycplugin', import.meta.url);
  const {manifest, files} = JSON.parse(readFileSync(path, 'utf8'));
  return files[manifest.entry];
}

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, 'Missing status fragment starting with ' + start);
  return source.slice(from, to);
}

function evaluate(code, context) {
  return runInNewContext('(() => {\n' + code + '\n})()', context, {
    timeout: 500,
    contextCodeGeneration: {strings: false, wasm: false},
  });
}

const acfun = between(source('video-acfun'), 'authQrPoll(arg)', '\n}');
const onError = between(acfun, '} catch (e) {', 'let j;');
function acfunStatus(step, error) {
  return evaluate('let res; try { throw error; ' + onError, {step, error, state: {}});
}

for (const [step, status] of [['scanResult', 'waiting'], ['acceptResult', 'scanned']]) {
  for (const code of ['E_NETWORK', 'E_TIMEOUT']) {
    test('AcFun preserves ' + status + ' on ' + code, () => {
      const result = acfunStatus(step, {code});
      assert.equal(result.status, status);
      if (status === 'scanned') assert.match(result.message, /确认/);
    });
  }
}

const hongguo = source('shortdrama-hongguo');
const intOf = between(hongguo, 'function intOf(', '\n}') + '\n}';
const poll = between(hongguo, 'authQrPoll(arg)', '\n}');
const progress = between(poll, 'const st = ', "if (st === 'confirmed'");
const confirmedEnd = "return { status: 'confirmed' };\n  }";
assert.ok(poll.includes(confirmedEnd));
const terminal = poll.slice(poll.indexOf(confirmedEnd) + confirmedEnd.length);
function hongguoStatus(d) {
  return evaluate([intOf, progress, terminal].join('\n'), {d});
}

for (const [status, values] of [
  ['waiting', ['new', 1]],
  ['scanned', ['scanned', 2]],
  ['expired', ['expired', 5, 4]],
]) {
  for (const value of values) {
    test('Hongguo keeps ' + value + ' as ' + status, () => {
      assert.equal(hongguoStatus({status: value, error_code: 0}).status, status);
    });
  }
}

// Older clients terminate on failed. Updated clients also distinguish these exact messages.
for (const [message, values] of [
  ['已取消登录，请刷新重试', ['cancel', 'cancelled']],
  ['已拒绝登录，请刷新重试', ['refuse', 'refused']],
]) {
  for (const value of values) {
    test('Hongguo reports ' + value + ' distinctly from expiry', () => {
      const result = hongguoStatus({status: value, error_code: 0});
      assert.equal(result.status, 'failed');
      assert.equal(result.message, message);
    });
  }
}

test('Hongguo keeps explicit status more specific than an unspecified error', () => {
  assert.match(hongguoStatus({status: 'CANCELLED', error_code: 1}).message, /取消/);
  assert.equal(hongguoStatus({status: 'expired', error_code: 1}).status, 'expired');
});

test('Hongguo does not infer expiry from an unspecified error', () => {
  const result = hongguoStatus({error_code: '1'});
  assert.equal(result.status, 'failed');
  assert.match(result.message, /失败/);
  assert.doesNotMatch(result.message, /过期/);
});

test('Hongguo does not infer a terminal state or a scan from an unknown status', () => {
  assert.equal(hongguoStatus({status: 'unrecognized', error_code: 0}).status, 'waiting');
});
