// 구글 장소 번호(place.id)가 없는 장소 글을 가려낸다.
//
// 매일 새벽 재확인(refresh.mjs)은 이 번호로만 휴업·폐업·영업시간을 다시 묻는다.
// 번호가 없는 글은 가게가 문을 닫아도 아무도 모른다. 2026-12-27 에 그런 글 178편을
// 하나씩 확인했더니 여섯 곳은 이미 닫았고, 거의 모든 글에 틀린 사실이 있었다.
//
// 행사와 필수정보 글은 장소 번호가 있을 이유가 없어 보지 않는다.
export const needsPlace = (d) =>
  !d.draft && !['event', 'essentials'].includes(d.category) && !d.place?.id;

// posts: [{ slug, data }] · known: 이미 알고 있는 글 이름들
// → fresh: 새로 생긴 글(누군가 장소를 붙여야 한다) · waiting: 아직 남은 옛 글
//   settled: 목록에 있지만 이제 번호가 있거나 내려간 글(목록에서 지워도 된다)
export function sortPlaceless(posts, known) {
  const now = new Set(posts.filter((p) => needsPlace(p.data)).map((p) => p.slug));
  const old = new Set(known);
  return {
    fresh: [...now].filter((s) => !old.has(s)).sort(),
    waiting: [...now].filter((s) => old.has(s)).sort(),
    settled: [...old].filter((s) => !now.has(s)).sort(),
  };
}
