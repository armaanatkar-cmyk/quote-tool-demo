import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { useSyncExternalStore } from "react";
import { AiOrb, type AiOrbState } from "../components/ui/ai-orb";
export { mountWorkshopPrompt } from "./workshop-prompt";
export type AgentPresentation = {
  state: AiOrbState;
  label: string;
  detail: string;
};
let snapshot: AgentPresentation = {
  state: "idle",
  label: "Ready when you are",
  detail: "A clear scope. A carefully sourced quote.",
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function setAgentState(next: AgentPresentation) {
  if (
    snapshot.state === next.state &&
    snapshot.label === next.label &&
    snapshot.detail === next.detail
  )
    return;
  snapshot = next;
  for (const notify of listeners) notify();
}
let motionPaused = false;
export function setOrbMotionPaused(paused: boolean) {
  motionPaused = paused;
  for (const notify of listeners) notify();
}
let avatarHosts: HTMLElement[] = [];
const avatarListeners = new Set<() => void>();
export function renderMessageAvatars(hosts: HTMLElement[]) {
  avatarHosts = hosts;
  for (const notify of avatarListeners) notify();
}
function MessageAvatars() {
  const agent = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
  const paused = useSyncExternalStore(
    subscribe,
    () => motionPaused,
    () => false,
  );
  const hosts = useSyncExternalStore(
    (listener) => {
      avatarListeners.add(listener);
      return () => {
        avatarListeners.delete(listener);
      };
    },
    () => avatarHosts,
    () => avatarHosts,
  );
  return (
    <>
      {hosts.map((host, index) =>
        createPortal(
          <AiOrb
            state={
              host.dataset.live === "true"
                ? agent.state
                : host.dataset.error === "true"
                  ? "error"
                  : "done"
            }
            size="md"
            decorative
            continuous
            paused={paused}
          />,
          host,
          String(index),
        ),
      )}
    </>
  );
}
const host = document.getElementById("agent-root");
if (host) createRoot(host).render(<MessageAvatars />);
