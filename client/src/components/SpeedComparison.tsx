import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { getAlgorithmBenchmark } from "../services/algorithm";
import { errorMessage } from "../services/api";
import { formatMicros, logTicks } from "../utils/benchmark";
import { InlineError } from "./ErrorState";
import { SubmitButton } from "./SubmitButton";
import type { AlgorithmBenchmark, BenchmarkRow } from "../types";

const SERIES = [
  { key: "greedyMicros", label: "Greedy", className: "series-greedy" },
  { key: "exactMicros", label: "Exact", className: "series-exact" },
  { key: "rulesMicros", label: "Exact with rules", className: "series-rules" },
] as const;

const HEIGHT = 300;
const MARGIN = { top: 16, right: 16, bottom: 44, left: 60 };

/** Times the solvers on the server and charts how they slow down as groups grow. */
export function SpeedComparison() {
  const [data, setData] = useState<AlgorithmBenchmark | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  async function handleRun() {
    setRunning(true);
    setError(null);
    try {
      setData(await getAlgorithmBenchmark());
    } catch (err) {
      setError(errorMessage(err, "Could not run the speed test"));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="card" aria-labelledby="speed-heading">
      <div className="card-header">
        <div>
          <h2 id="speed-heading">How fast is each method?</h2>
          <p className="small muted">
            Greedy makes one quick pass. The exact solver checks every combination of people, so
            each extra person roughly doubles its work.
          </p>
        </div>
        {data ? (
          <button type="button" className="btn btn-sm" onClick={() => setShowTable((v) => !v)}>
            {showTable ? "Show chart" : "Show as table"}
          </button>
        ) : (
          <SubmitButton type="button" busy={running} busyLabel="Measuring…" onClick={handleRun}>
            Run speed test
          </SubmitButton>
        )}
      </div>

      {error && <InlineError message={error} />}
      {data && (
        <>
          <Takeaway row={data.rows[data.rows.length - 1]} />
          {showTable ? <SpeedTable rows={data.rows} /> : <SpeedChart rows={data.rows} />}
          <p className="small muted" style={{ marginTop: "0.75rem" }}>
            Typical time to settle one group, measured on this server with {data.groupsPerSize}{" "}
            made-up groups of each size. The groups are chosen to be hard: no two people simply
            cancel out. Exact search stops at 18 people, or 14 with payment rules.
          </p>
        </>
      )}
    </section>
  );
}

function Takeaway({ row }: { row: BenchmarkRow }) {
  return (
    <p style={{ marginBottom: "1rem" }}>
      With {row.people} people, greedy takes <strong>{formatMicros(row.greedyMicros)}</strong> and
      needs {row.greedyPayments} payments on average. The exact solver takes{" "}
      <strong>{formatMicros(row.exactMicros)}</strong> and needs {row.exactPayments}.
    </p>
  );
}

/**
 * Time against group size. The time axis is logarithmic because the
 * slowest solver takes thousands of times longer than the quickest:
 * on an ordinary axis two of the three lines would lie flat on zero.
 */
function SpeedChart({ rows }: { rows: BenchmarkRow[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  const wrapper = useRef<HTMLDivElement>(null);

  // Drawn at its real width, so the text stays readable on a phone.
  useEffect(() => {
    if (!wrapper.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(wrapper.current);
    return () => observer.disconnect();
  }, []);

  const times = rows.flatMap((r) => SERIES.map((s) => r[s.key])).filter((t) => t !== null);
  const ticks = logTicks(Math.min(...times), Math.max(...times));
  const low = Math.log10(ticks[0]);
  const high = Math.log10(ticks[ticks.length - 1]);

  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotBottom = HEIGHT - MARGIN.bottom;
  const x = (index: number) => MARGIN.left + (index / (rows.length - 1)) * plotWidth;
  const y = (micros: number) =>
    plotBottom - ((Math.log10(micros) - low) / (high - low)) * (plotBottom - MARGIN.top);

  function handlePointer(e: PointerEvent<SVGSVGElement>) {
    const offset = e.clientX - e.currentTarget.getBoundingClientRect().left - MARGIN.left;
    const nearest = Math.round((offset / plotWidth) * (rows.length - 1));
    setActive(Math.min(rows.length - 1, Math.max(0, nearest)));
  }

  function handleKey(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    setActive((i) => Math.min(rows.length - 1, Math.max(0, (i ?? 0) + step)));
  }

  return (
    <>
      <div className="chart-legend speed-legend" aria-hidden="true">
        {SERIES.map((s) => (
          <span key={s.key}>
            <i className={`line-key ${s.className}`} /> {s.label}
          </span>
        ))}
      </div>
      <div className="speed-chart" ref={wrapper}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label="Line chart of solving time by group size. Use the left and right arrow keys to read values."
          tabIndex={0}
          onPointerMove={handlePointer}
          onPointerDown={handlePointer}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((i) => i ?? 0)}
          onBlur={() => setActive(null)}
          onKeyDown={handleKey}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                className="chart-grid"
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(t)}
                y2={y(t)}
              />
              <text className="chart-tick" x={MARGIN.left - 8} y={y(t) + 4} textAnchor="end">
                {formatMicros(t)}
              </text>
            </g>
          ))}
          {rows.map((r, i) => (
            <text key={r.people} className="chart-tick" x={x(i)} y={plotBottom + 18} textAnchor="middle">
              {r.people}
            </text>
          ))}
          <text
            className="chart-tick"
            x={MARGIN.left + plotWidth / 2}
            y={HEIGHT - 6}
            textAnchor="middle"
          >
            People in the group
          </text>

          {active !== null && (
            <line className="chart-crosshair" x1={x(active)} x2={x(active)} y1={MARGIN.top} y2={plotBottom} />
          )}
          {SERIES.map((s) => {
            // Only the last groups can be missing, so each line is unbroken.
            const points = rows.flatMap((r, i) => {
              const micros = r[s.key];
              return micros === null ? [] : [{ people: r.people, cx: x(i), cy: y(micros) }];
            });
            return (
              <g key={s.key} className={`speed-series ${s.className}`} data-testid={s.key}>
                <polyline points={points.map((p) => `${p.cx},${p.cy}`).join(" ")} />
                {points.map((p) => (
                  <circle key={p.people} cx={p.cx} cy={p.cy} r={4} />
                ))}
              </g>
            );
          })}
        </svg>
        {active !== null && (
          <div
            className="chart-tooltip"
            role="status"
            style={
              x(active) > width / 2
                ? { right: width - x(active) + 12 }
                : { left: x(active) + 12 }
            }
          >
            <span className="muted">{rows[active].people} people</span>
            {SERIES.map((s) => {
              const micros = rows[active][s.key];
              return (
                <span key={s.key}>
                  <i className={`line-key ${s.className}`} />
                  <strong>{micros === null ? "Not run" : formatMicros(micros)}</strong> {s.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <p className="small muted">
        Each line up the side is 10 times slower than the one below it.
      </p>
    </>
  );
}

function SpeedTable({ rows }: { rows: BenchmarkRow[] }) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">People</th>
            {SERIES.map((s) => (
              <th key={s.key} scope="col" className="num">
                {s.label}
              </th>
            ))}
            <th scope="col" className="num">
              Greedy payments
            </th>
            <th scope="col" className="num">
              Exact payments
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.people}>
              <th scope="row">{r.people}</th>
              {SERIES.map((s) => {
                const micros = r[s.key];
                return (
                  <td key={s.key} className="num">
                    {micros === null ? "Not run" : formatMicros(micros)}
                  </td>
                );
              })}
              <td className="num">{r.greedyPayments}</td>
              <td className="num">{r.exactPayments}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
