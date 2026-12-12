import React from "react";
import ReactDOM from "react-dom/client";
import App from "./ui/App";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
const bench = import.meta.env.DEV ? new URLSearchParams(location.search).get("bench") : null;

if (bench === "flip") {
  import("./dev/bench/FlipBench").then(({ FlipBench }) => root.render(<FlipBench />));
} else {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
