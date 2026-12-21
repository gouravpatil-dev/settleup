import { render } from "@testing-library/react";
import { App } from "../App";

/** Renders the whole app (real router, providers) at a given URL. */
export function renderAt(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}
