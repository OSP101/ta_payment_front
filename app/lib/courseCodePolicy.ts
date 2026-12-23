export type CourseCodeRule = { id: string; name: string; kind: "digits" | "prefix" | "letters"; prefix: string; letters: number; digits: number };
export type CourseCodePolicy = { version: number; rules: CourseCodeRule[]; updated_at: string; updated_by_name: string };
export const COURSE_CODE_MAX_LENGTH = 24;
export const normalizeCourseCode = (code: string) => code.toUpperCase().replace(/\s+/gu, "");
export function courseCodeMatches(code: string, rules: CourseCodeRule[]): boolean {
  if (!code || code.length > COURSE_CODE_MAX_LENGTH) return false;
  return rules.some(r => {
    if (!Number.isInteger(r.digits) || r.digits < 1 || r.digits > 12 || code.length < r.digits) return false;
    const head = code.slice(0, -r.digits), tail = code.slice(-r.digits);
    if (!/^[0-9]+$/.test(tail)) return false;
    return r.kind === "digits" ? head === "" : r.kind === "prefix" ? head === r.prefix
      : r.kind === "letters" && head.length === r.letters && /^[A-Z]+$/.test(head);
  });
}
export function courseCodeExample(rule: CourseCodeRule) {
  return (rule.kind === "prefix" ? rule.prefix : rule.kind === "letters" ? "C".repeat(Math.max(0, Math.min(8, rule.letters))) : "")
    + "123456789012".slice(0, Math.max(0, Math.min(12, rule.digits)));
}
export function validCourseCodeRule(rule: CourseCodeRule) {
  return rule.name.trim().length >= 1 && rule.name.trim().length <= 100 && !/[\r\n]/.test(rule.name)
    && Number.isInteger(rule.digits) && rule.digits >= 1 && rule.digits <= 12
    && (rule.kind === "digits" ? !rule.prefix && rule.letters === 0
      : rule.kind === "prefix" ? /^[A-Z]{1,8}$/.test(rule.prefix) && rule.letters === 0
        : rule.kind === "letters" && !rule.prefix && Number.isInteger(rule.letters) && rule.letters >= 1 && rule.letters <= 8);
}
