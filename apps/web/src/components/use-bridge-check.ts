import { useEffect, useRef } from "react";
import { useNetwork } from "@/lib/network";
import { useRequest } from "./common";

// Every network, direction or mode change remounts the form. Also cancel in-flight
// reads when editing in place, even if the next request uses the very same input.
export function useBridgeCheck<T>() {
  const request = useRequest<T>();
  const { signal } = useNetwork();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    active.current?.abort();
    request.reset();
  }
  function run(fn: (session: AbortSignal) => Promise<T>) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    return request.run(() => fn(AbortSignal.any([signal, controller.signal])));
  }
  return { ...request, reset, run };
}
