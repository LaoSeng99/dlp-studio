import React from "react";
import ReactDOM from "react-dom/client";
import { autoRetryDelays } from "./core/task";
import { loadPlatform } from "./platform";
import { createAppStore } from "./store";
import { StoreProvider } from "./store/context";
import App from "./ui/App";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
const bench = import.meta.env.DEV ? new URLSearchParams(location.search).get("bench") : null;

if (bench === "flip") {
  import("./dev/bench/FlipBench").then(({ FlipBench }) => root.render(<FlipBench />));
} else {
  loadPlatform().then((platform) => {
    const store = createAppStore(platform);
    if (import.meta.env.DEV) {
      const dlp: Record<string, unknown> = { platform, store, retryDelays: autoRetryDelays };
      Object.assign(window, { __dlp: dlp });
      import('./dev/run').then(({ devRun }) => (dlp.run = devRun(platform)));
    }
    root.render(
      <React.StrictMode>
        <StoreProvider store={store}>
          <App />
        </StoreProvider>
      </React.StrictMode>,
    );
    const booted = store.app.getState().bootstrap();
    if (import.meta.env.MODE === 'fake') {
      const scenario = new URLSearchParams(location.search).get('scenario');
      booted.then(() => import('./dev/seed')).then(({ seed }) => seed(store, scenario, platform));
    }
  });
}
