"use client";
import ProblemReportModal from "./ProblemReportModal";
import { SWRConfig } from "swr";
import { Toast } from "@heroui/react";
import { toast } from "../lib/toast";
import { fetcher, ApiError, errMessage } from "../lib/api";
import { tc } from "../lib/i18n/client";
import { ObsoleteReadError } from "../lib/pageRequests";

export default function SWRProvider({ children, canReport = false }: { children: React.ReactNode; canReport?: boolean }) {
  return (
    <SWRConfig
      value={{
        fetcher,
        // Don't hammer the backend when it's down; SWR retries with backoff.
        errorRetryCount: 3,
        shouldRetryOnError: (err) => err instanceof ObsoleteReadError || !(err instanceof Error && err.name === "AbortError"),
        onErrorRetry: (err, key, config, revalidate, options) => {
          if (err instanceof ObsoleteReadError) {
            // SWR's revalidate callback checks for live subscribers. A shared
            // layout may still need the data; a page we left does not retry.
            setTimeout(() => revalidate(options), 200);
            return;
          }
          SWRConfig.defaultValue.onErrorRetry(err, key, config, revalidate, options);
        },
        onError: (err) => {
          if (err instanceof Error && err.name === "AbortError") return;
          // 401/403 are handled by api.ts (redirect / gated UI). Surface only
          // real read failures the user can't otherwise see, and stay quiet for
          // auth so we don't stack a toast on top of a redirect.
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return;
          const msg = err instanceof Error ? errMessage(err) : tc("โหลดข้อมูลไม่สำเร็จ");
          toast.danger(msg);
        },
      }}
    >
      {children}
      <Toast.Provider placement="top end" />
      <ProblemReportModal canReport={canReport} />
    </SWRConfig>
  );
}
