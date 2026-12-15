import { createRoot } from "react-dom/client";
import NotFound from "@/pages/not-found";
import VoiceMeter from "@/pages/voice-meter";
import "./index.css";
import "./settings.css";
import "./meter.css";

const home = location.pathname === "/" || location.pathname === "/index.html";
createRoot(document.getElementById("root")!).render(home ? <VoiceMeter /> : <NotFound />);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Service worker registration failed:", error);
    });
  });
}
