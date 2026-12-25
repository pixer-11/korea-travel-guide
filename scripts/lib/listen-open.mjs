// 검사용 임시 서버를 여는 문.
//
// fetch 와 크롬은 규격으로 정해진 몇몇 포트에는 아예 접속하지 않는다("bad port",
// ERR_UNSAFE_PORT). listen(0) 은 운영체제가 고른 번호를 받는데, 임시 포트가 1024번부터인
// PC 에서는 가끔 그 번호가 걸린다. 2026-12-25 에 4190번을 받아 멀쩡한 검사 하나가 떨어졌다.
// 막힌 번호가 나오면 닫고 다시 연다. 목록: https://fetch.spec.whatwg.org/#port-blocking (1024번 이상만)
const BLOCKED = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566,
  6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

export const blockedPorts = () => [...BLOCKED];

/** Listen on a free port that fetch and Chrome are willing to open. Resolves to the server. */
export async function listenOpen(server, host) {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, host, () => { server.off('error', reject); resolve(); });
    });
    if (!BLOCKED.has(server.address().port)) return server;
    await new Promise((resolve) => server.close(resolve));
  }
  throw new Error('listenOpen: 20번 연속으로 막힌 포트를 받았습니다');
}
