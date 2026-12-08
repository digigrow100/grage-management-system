"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download } from "lucide-react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function subscribeToDisplayMode(onChange: () => void) {
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches;
}

export function InstallAppButton({ light = false }: { light?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installedByEvent, setInstalledByEvent] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const installed = useSyncExternalStore(subscribeToDisplayMode, isStandalone, () => false) || installedByEvent;

  useEffect(() => {
    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalledByEvent(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", handlePrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handlePrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (installed) return null;

  async function handleInstall() {
    if (!prompt) {
      setShowInstructions((visible) => !visible);
      return;
    }
    await prompt.prompt();
    const choice = await prompt.userChoice;
    setPrompt(null);
    if (choice.outcome === "dismissed") setShowInstructions(true);
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleInstall}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          light
            ? "text-accent-700 hover:bg-accent-50"
            : "text-slate-300 hover:bg-white/5 hover:text-white"
        }`}
      >
        <Download size={16} /> Install app
      </button>
      {showInstructions ? (
        <p className={`px-3 pb-2 text-xs ${light ? "text-slate-500" : "text-slate-400"}`}>
          Open your browser menu and choose Install app or Add to Home Screen.
        </p>
      ) : null}
    </div>
  );
}
