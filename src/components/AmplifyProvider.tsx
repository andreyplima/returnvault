"use client";

import { useEffect } from "react";
import { Amplify } from "aws-amplify";
import { setAmplifyOutputsLoaded } from "@/lib/data-adapter";

async function fetchAmplifyOutputs(): Promise<Record<string, unknown> | null> {
  for (const url of ["/api/amplify-config", "/amplify_outputs.json"]) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = (await res.json()) as Record<string, unknown>;
      if (data && typeof data === "object" && "auth" in data) {
        return data;
      }
    } catch {
      // try next path
    }
  }
  return null;
}

export function AmplifyProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BACKEND_MODE !== "amplify") {
      setAmplifyOutputsLoaded(false);
      return;
    }

    fetchAmplifyOutputs()
      .then((outputs) => {
        if (outputs) {
          Amplify.configure(outputs, { ssr: true });
          setAmplifyOutputsLoaded(true);
          window.dispatchEvent(new Event("returnvault:amplify-ready"));
        } else {
          setAmplifyOutputsLoaded(false);
        }
      })
      .catch(() => {
        setAmplifyOutputsLoaded(false);
      });
  }, []);

  return <>{children}</>;
}
