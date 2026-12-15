import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type {
  HardwareProfile,
  HardwareTelemetry,
  StateSnapshot,
} from "@/types/contract";

export interface HardwareController {
  hardware: HardwareProfile | null;
  telemetry: HardwareTelemetry | null;
  loading: boolean;
  error: string | null;
  refresh(): Promise<void>;
}

export interface UseHardwareOptions {
  snapshot?: StateSnapshot | HardwareProfile | null;
  profile?: HardwareProfile | null;
  telemetry?: HardwareTelemetry | null;
}

export function useHardware({
  snapshot = null,
  profile = null,
  telemetry = null,
}: UseHardwareOptions = {}): HardwareController {
  const mountedRef = useRef(false);
  const requestRef = useRef(0);
  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const snapshotProfile = profile ?? (snapshot !== null && "hardware" in snapshot ? snapshot.hardware : snapshot);

  const load = useCallback(async (refresh: boolean): Promise<void> => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError(null);

    try {
      const profile = await api.getHardware(refresh);
      if (mountedRef.current && requestRef.current === requestId) {
        setHardware(profile);
      }
    } catch (cause) {
      if (mountedRef.current && requestRef.current === requestId) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (mountedRef.current && requestRef.current === requestId) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(false);

    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (snapshotProfile !== null) {
      requestRef.current += 1;
      setHardware(snapshotProfile);
      setLoading(false);
      setError(null);
    }
  }, [snapshotProfile]);

  const refresh = useCallback(async (): Promise<void> => {
    await load(true);
  }, [load]);

  return {
    hardware,
    telemetry,
    loading,
    error,
    refresh,
  };
}
