import React from "react";
import ReactDOM from "react-dom/client";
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
    if (import.meta.env.DEV) Object.assign(window, { __dlp: { platform, store } });
    root.render(
      <React.StrictMode>
        <StoreProvider store={store}>
          <App />
        </StoreProvider>
      </React.StrictMode>,
    );
    store.app.getState().bootstrap();
  });
}
