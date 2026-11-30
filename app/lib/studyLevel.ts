/** Only master’s and doctoral students are exempt from their own timetable. */
export function requiresClassSchedule(level?: string | null): boolean {
  return level !== "master" && level !== "phd";
}
