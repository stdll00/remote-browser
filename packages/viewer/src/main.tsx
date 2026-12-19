import { render } from "preact";
import { App } from "./app";

// Keep the host's chosen toolbar geometry in the snapshot. Evaluating the pointer
// media query again inside a touch device's replay would move the nested viewport.
const touchLayout = window.matchMedia("(pointer: coarse), (max-width: 720px)");
function updateLayout() {
  document.documentElement.toggleAttribute("data-touch-layout", touchLayout.matches);
}
touchLayout.addEventListener("change", updateLayout);
updateLayout();

render(<App />, document.getElementById("root")!);
