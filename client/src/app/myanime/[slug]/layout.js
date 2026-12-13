import { findGameBySlug } from '../../games/_lib/gameCatalog';

// 탭 제목: 게임 이름 (예: "문명 아카이브 | 케이의 게임개발소").
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const game = findGameBySlug(slug);
  return { title: game?.title || 'MyAnime' };
}

export default function MyanimeSlugLayout({ children }) {
  return children;
}
