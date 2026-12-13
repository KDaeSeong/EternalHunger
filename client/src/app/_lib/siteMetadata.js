// "%s | 케이의 게임개발소" — section layouts that have child layouts with their own
// titles must pass this template on (a plain string title ends the template).
export const SITE_NAME = '케이의 게임개발소';
export const SITE_TITLE_TEMPLATE = `%s | ${SITE_NAME}`;

export function sectionTitle(name) {
  return { default: name, template: SITE_TITLE_TEMPLATE };
}
