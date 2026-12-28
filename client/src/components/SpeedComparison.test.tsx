import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { SpeedComparison } from "./SpeedComparison";
import { mockApi } from "../test/mockApi";

const benchmark = {
  groupsPerSize: 5,
  rows: [
    { people: 12, greedyMicros: 0.64, exactMicros: 40, rulesMicros: 170, greedyPayments: 10.6, exactPayments: 9 },
    { people: 14, greedyMicros: 0.81, exactMicros: 170, rulesMicros: 850, greedyPayments: 13, exactPayments: 11 },
    { people: 18, greedyMicros: 1.1, exactMicros: 4200, rulesMicros: null, greedyPayments: 16.6, exactPayments: 13 },
  ],
};

const runButton = () => screen.getByRole("button", { name: "Run speed test" });

async function renderAndRun() {
  render(<SpeedComparison />);
  fireEvent.click(runButton());
  return screen.findByRole("img", { name: /solving time by group size/ });
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("SpeedComparison", () => {
  it("measures only when asked, then sums up the biggest group", async () => {
    const fetchMock = mockApi({ "GET /algorithm/benchmark": { body: benchmark } });
    render(<SpeedComparison />);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(runButton());
    const summary = await screen.findByText(/With 18 people/);
    expect(summary).toHaveTextContent("greedy takes 1.1 µs and needs 16.6 payments on average");
    expect(summary).toHaveTextContent("The exact solver takes 4.2 ms and needs 13.");
  });

  it("ends the payment rules line where that search stops", async () => {
    mockApi({ "GET /algorithm/benchmark": { body: benchmark } });
    await renderAndRun();
    expect(screen.getByTestId("exactMicros").querySelectorAll("circle")).toHaveLength(3);
    expect(screen.getByTestId("rulesMicros").querySelectorAll("circle")).toHaveLength(2);
  });

  it("reads out values with the arrow keys", async () => {
    mockApi({ "GET /algorithm/benchmark": { body: benchmark } });
    const chart = await renderAndRun();
    fireEvent.focus(chart);
    expect(screen.getByRole("status")).toHaveTextContent("12 people");

    fireEvent.keyDown(chart, { key: "ArrowRight" });
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    fireEvent.keyDown(chart, { key: "ArrowRight" }); // already at the end
    expect(screen.getByRole("status")).toHaveTextContent("18 people");
    expect(screen.getByRole("status")).toHaveTextContent("Not run Exact with rules");
  });

  it("shows the same numbers as a table", async () => {
    mockApi({ "GET /algorithm/benchmark": { body: benchmark } });
    await renderAndRun();
    fireEvent.click(screen.getByRole("button", { name: "Show as table" }));
    const row = screen.getByRole("rowheader", { name: "18" }).closest("tr")!;
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "1.1 µs", "4.2 ms", "Not run", "16.6", "13",
    ]);
  });

  it("shows an error and lets you try again", async () => {
    mockApi({
      "GET /algorithm/benchmark": { status: 429, body: { error: { message: "Too many requests" } } },
    });
    render(<SpeedComparison />);
    fireEvent.click(runButton());
    expect(await screen.findByText(/Too many requests/)).toBeInTheDocument();
    expect(runButton()).toBeEnabled();
  });
});
