import React from "react";
import ReactDOM from "react-dom/client";
import { loadPlatform } from "./platform";
import App from "./ui/App";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
const bench = import.meta.env.DEV ? new URLSearchParams(location.search).get("bench") : null;

if (bench === "flip") {
  import("./dev/bench/FlipBench").then(({ FlipBench }) => root.render(<FlipBench />));
} else {
  loadPlatform().then((platform) => {
    if (import.meta.env.DEV) Object.assign(window, { __dlp: platform });
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  });
}
