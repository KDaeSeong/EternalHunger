// 탭 제목: "MyAnime | 케이의 게임개발소". 하위 게임 제목에도 사이트 이름이 붙습니다.
import { sectionTitle } from '../_lib/siteMetadata';

export const metadata = { title: sectionTitle('MyAnime') };

export default function MyanimeLayout({ children }) {
  return children;
}
