// 탭 제목: "게임 허브 | 케이의 게임개발소". 하위 게임 layout의 제목에도 사이트 이름이 붙습니다.
import { sectionTitle } from '../_lib/siteMetadata';

export const metadata = { title: sectionTitle('게임 허브') };

export default function GamesLayout({ children }) {
  return children;
}
