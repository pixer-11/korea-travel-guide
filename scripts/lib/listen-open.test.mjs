import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { listenOpen, blockedPorts } from './listen-open.mjs';

// 운영체제가 정해 준 순서대로 번호를 내주는 가짜 서버.
function serverGiving(ports) {
  const s = new EventEmitter();
  s.opened = 0; s.closed = 0;
  s.listen = (_, __, cb) => { s.port = ports[Math.min(s.opened++, ports.length - 1)]; queueMicrotask(cb); };
  s.address = () => ({ port: s.port });
  s.close = (cb) => { s.closed++; queueMicrotask(cb); };
  return s;
}

test('막힌 포트를 받으면 닫고 다시 연다', async () => {
  const s = await listenOpen(serverGiving([4190, 6667, 5123]));
  assert.equal(s.address().port, 5123);
  assert.deepEqual([s.opened, s.closed], [3, 2]);
});

test('쓸 수 있는 포트면 한 번에 끝낸다', async () => {
  const s = await listenOpen(serverGiving([4191]));
  assert.deepEqual([s.opened, s.closed], [1, 0]);
});

test('끝없이 막힌 포트만 나오면 멈추고 알린다', async () => {
  await assert.rejects(listenOpen(serverGiving([4190])), /막힌 포트/);
});

test('목록의 번호는 fetch 가 정말로 거절하고, 바로 옆 번호는 거절하지 않는다', async () => {
  const why = async (port) => fetch(`http://127.0.0.1:${port}/`).then(() => 'open', (e) => e.cause?.message ?? e.message);
  for (const port of blockedPorts()) assert.match(await why(port), /bad port/, String(port));
  for (const port of [1718, 4189, 4191, 6670, 10081]) assert.doesNotMatch(await why(port), /bad port/, String(port));
});

test('진짜 서버도 열리고 답한다', async () => {
  const srv = await listenOpen(http.createServer((_, res) => res.end('ok')), '127.0.0.1');
  try { assert.equal(await fetch(`http://127.0.0.1:${srv.address().port}/`).then((r) => r.text()), 'ok'); }
  finally { srv.close(); }
});
