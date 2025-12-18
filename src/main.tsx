import ReactDOM from "react-dom/client";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  // Remove StrictMode to avoid double mount in dev
  <App />
);
