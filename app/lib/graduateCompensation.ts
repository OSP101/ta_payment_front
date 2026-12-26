/** Graduate duties are weekly declarations, not a fixed attendance hour. */
export function graduateTeachingPerPeriod(help: number, lecture: number, lab: number, lectureMeetings: number, labMeetings: number) {
  const total = lecture + lab;
  const scale = total > 0 ? Math.min(1, Math.max(0, help) / total) : 0;
  return {
    lecture: lectureMeetings > 0 ? lecture * scale / lectureMeetings : 0,
    lab: labMeetings > 0 ? lab * scale / labMeetings : 0,
  };
}

/** The API returns the course-aware term allowance separately from the monthly rate. */
export function graduateSpecialAllowance(rates: { graduate_special_term_allowance?: number }) {
  return rates.graduate_special_term_allowance ?? 0;
}

export function graduateWeeklyPaidDuties(grade: number, prep: number, other: number, reviewCap: number) {
  return Math.min(grade, reviewCap) + prep + other;
}

/** Reserve the term allowance once per graduate TA, not the monthly rate. */
export function graduateSpecialReservation(termAllowance: number, people: number, already: number, cap: number) {
  const committed = already + people * termAllowance;
  return { committed, remaining: Math.max(0, cap - committed), over: committed > cap };
}
