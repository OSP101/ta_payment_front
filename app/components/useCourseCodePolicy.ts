"use client";
import useSWR from "swr";
import { type CourseCodePolicy, courseCodeMatches, courseCodeExample } from "@/app/lib/courseCodePolicy";
export function useCourseCodePolicy(enabled = true) {
  const result = useSWR<CourseCodePolicy>(enabled ? "/settings/course-codes" : null, { onError: () => {} });
  const policy = result.data && Array.isArray(result.data.rules) && result.data.rules.length ? result.data : undefined;
  return { ...result, data: policy, matches: (code: string) => !!policy && courseCodeMatches(code, policy.rules),
    examples: policy?.rules.map(courseCodeExample).join(", ") ?? "" };
}
