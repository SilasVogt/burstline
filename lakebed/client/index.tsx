import { useEffect, useRef, useState } from "preact/hooks";
import { markers, metres, reviewTime, type Pair } from "../shared/signal";
import { scan, type Scan } from "./scan";

const sample =
  "https://raw.githubusercontent.com/SilasVogt/burstline/fec60e90da60bc738c1f4f320d0b59b2e513da24/public/demo.mp4";
const action =
  "flex items-center justify-center gap-2 min-h-12 rounded-xl bg-[#304ffe] px-5 font-semibold text-white active:bg-blue-800 disabled:opacity-50 cursor-pointer";
const subtle =
  "flex items-center justify-center gap-2 min-h-11 rounded-xl border border-slate-200 bg-white px-4 font-medium active:bg-slate-100 cursor-pointer";
function Mark() {
  return (
    <svg viewBox="-20 -20 40 40" width="35" height="35" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <path
          key={i}
          transform={"rotate(" + 22.5 * i + ")"}
          stroke="#304ffe"
          stroke-width="2.8"
          stroke-linecap="round"
          d={"M0 5V" + (i % 2 ? 18 : 13)}
        />
      ))}
    </svg>
  );
}

function Artwork() {
  // A radial time scale, with a second smaller burst set back to the right.
  return (
    <svg
      viewBox="0 0 640 230"
      role="img"
      aria-label="Two fireworks against a night sky"
      className="absolute inset-0 w-full h-full"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <radialGradient id="sky" cx="47%" cy="80%" r="80%">
          <stop stop-color="#28419b" />
          <stop offset="1" stop-color="#0d1434" />
        </radialGradient>
        <radialGradient id="glow">
          <stop stop-color="#fff" />
          <stop offset=".13" stop-color="#ffd7a1" />
          <stop offset="1" stop-color="#ff8e4d" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="230" fill="url(#sky)" />
      {Array.from({ length: 200 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 373.24) % 640}
          cy={(i * i * 99.32) % 230}
          r={i % 8 === 0 ? 0.85 : 0.45}
          fill="white"
          opacity={0.3 + (i % 5) * 0.11}
        />
      ))}
      {[
        [210, 105, 1.08],
        [430, 150, 0.66],
        [533, 45, 0.28],
      ].map(([x, y, k], i) => (
        <g
          key={i}
          transform={"translate(" + x + " " + y + ") scale(" + k + ")"}
        >
          {Array.from({ length: 106 }, (_, j) => {
            const angle = j * 2.39996,
              r = 48 + 55 * Math.cos(j * 11.152) ** 2,
              a = r * Math.cos(angle),
              b = r * Math.sin(angle);
            const color =
              i === 0
                ? ["#ffd49c", "#ff926e", "#ffdfb6", "#fff9ec"][j % 4]
                : ["#7deaff", "#90afff", "#d2f9ff"][j % 3];
            return (
              <g key={j} stroke={color} fill={color}>
                <path
                  d={
                    "M" +
                    a * 0.14 +
                    " " +
                    b * 0.14 +
                    " Q " +
                    a * 0.65 +
                    " " +
                    b * 0.65 +
                    " " +
                    a +
                    " " +
                    (b + 15)
                  }
                  fill="none"
                  stroke-width={j % 3 === 0 ? 1.6 : 0.85}
                  stroke-dasharray={j % 2 ? "1 3" : "12 3 2 3"}
                  opacity={0.45 + (j % 4) * 0.16}
                />
                <circle cx={a} cy={b + 15} r={j % 4 === 0 ? 1.5 : 0.65} />
              </g>
            );
          })}
          <circle r="26" fill="url(#glow)" />
        </g>
      ))}
    </svg>
  );
}

function time(s: number) {
  const centiseconds = Math.round(s * 100);
  return (
    Math.floor(centiseconds / 6000) +
    ":" +
    ((centiseconds % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}
type Clip = { url: string; name: string; blob: Blob };
type Mode = "pick" | "ready" | "scan" | "results";

// Keep the boxes in sync between coarse timeupdate events without
// redrawing the waveform or every result row at the video frame rate.
function Overlay({
  video,
  pairs,
  seconds,
  selected,
  distance,
}: {
  video: HTMLVideoElement | null;
  pairs: Pair[];
  seconds: number;
  selected: number;
  distance: (p: Pair) => string;
}) {
  const [playingTime, tick] = useState<number | null>(null);
  useEffect(() => {
    if (!video) return;
    let frame = 0;
    function update() {
      if (!video || video.paused) {
        tick(null);
        return;
      }
      tick(video.currentTime);
      frame = requestAnimationFrame(update);
    }
    function sync() {
      cancelAnimationFrame(frame);
      update();
    }
    sync();
    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    return () => {
      cancelAnimationFrame(frame);
      video.removeEventListener("play", sync);
      video.removeEventListener("pause", sync);
    };
  }, [video]);
  if (!video) return null;
  const active = markers(
    pairs,
    playingTime ?? seconds,
    video.paused ? selected : -1,
    video.videoWidth,
    video.videoHeight,
    video.clientWidth,
    video.clientHeight,
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {active.map(({ index, square, compact }, order) => {
        const burst = pairs[index],
          label = distance(burst);
        return (
          <div key={index} className={order === 0 ? "relative z-10" : ""}>
            {square && (
              <div
                data-burst-box={index + 1}
                style={{
                  left: square.left,
                  top: square.top,
                  width: square.side,
                  height: square.side,
                }}
                className="absolute rounded-[4px] border-2 border-white shadow-[0_0_0_1px_#070d26aa,inset_0_0_0_1px_#070d26aa]"
              />
            )}
            <div
              style={{
                left:
                  compact && square
                    ? square.left + square.side / 2
                    : (square?.labelX ?? "50%"),
                top: square?.labelY ?? 12,
              }}
              className={
                "absolute flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md text-xs font-semibold tabular-nums text-white shadow-md " +
                (compact ? "px-1 py-0.5 " : "px-1.5 py-1 ") +
                (square ? "bg-[#233fde] " : "bg-[#131932ed] ") +
                (square?.above ? "-translate-y-full" : "")
              }
            >
              <span className="grid min-w-4 place-content-center rounded-full bg-white px-1 text-[11px] font-bold text-[#233fde]">
                {index + 1}
              </span>
              {!square && <span>Possibly off-screen</span>}
              {!compact && label !== "—" && (
                <span>
                  {label}
                  {burst.uncertain ? " ?" : ""}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function App() {
  const [clip, setClip] = useState<Clip | null>(null);
  const [mode, setMode] = useState<Mode>("pick");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [retryPlayback, setRetryPlayback] = useState<(() => void) | null>(null);
  const [progress, setProgress] = useState(0);
  const [data, setData] = useState<Scan | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [selected, select] = useState(0);
  const [shown, show] = useState(60);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [temp, setTemp] = useState("20");
  const [feet, setFeet] = useState(false);
  const [drag, setDrag] = useState(false);
  const [size, resize] = useState(0);
  const [flashText, flashInput] = useState("");
  const [boomText, boomInput] = useState("");
  const [invalid, setInvalid] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const soundField = useRef<HTMLInputElement>(null);
  const graph = useRef<HTMLCanvasElement>(null);
  const info = useRef<HTMLDialogElement>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const abort = useRef<AbortController | null>(null);
  const valid =
    temp.trim() !== "" &&
    Number(temp) >= -50 &&
    Number(temp) <= 60 &&
    Number.isFinite(Number(temp));
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip],
  );
  useEffect(() => {
    document.title = "Burstline · Firework distance";
    const layout = () => resize((x) => x + 1);
    window.addEventListener("resize", layout);
    return () => {
      window.removeEventListener("resize", layout);
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (mode !== "ready" || ready) return;
    const timer = window.setTimeout(() => {
      reset();
      setError(
        "This video didn’t open. Try a shorter clip or an H.264 MP4 with AAC sound.",
      );
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [clip, mode, ready]);
  const distance = (p: Pair) => {
    const m = metres(p, Number(temp));
    return m === undefined || !valid
      ? "—"
      : feet
        ? Math.round(m * 3.28084) + " ft"
        : m + " m";
  };
  function reset() {
    abort.current?.abort();
    video.current?.pause();
    setClip(null);
    setMode("pick");
    setError("");
    setLoading(false);
    setRetryPlayback(null);
    setReady(false);
    setData(null);
    setPairs([]);
    show(60);
    select(0);
    setDraft(false);
    setEdit(false);
    setSeconds(0);
  }
  function choose(blob: Blob, name: string) {
    reset();
    setClip({ url: URL.createObjectURL(blob), blob, name });
    setMode("ready");
  }
  async function example() {
    const token = new AbortController();
    abort.current = token;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(sample, { signal: token.signal });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (!token.signal.aborted)
        choose(
          blob.slice(0, blob.size, "video/mp4"),
          "Fireworks · Sample clip",
        );
    } catch {
      if (!token.signal.aborted) {
        setLoading(false);
        setError("Could not open the sample. Choose a video from your device.");
      }
    }
  }
  function seek(t: number) {
    const v = video.current;
    if (v && !v.error) {
      v.pause();
      v.currentTime = t;
    }
    setSeconds(t);
  }
  function showBurst(t: number) {
    seek(t);
    video.current?.scrollIntoView({ block: "nearest" });
  }
  async function start() {
    const v = video.current;
    if (!v || !clip || !ready || mode !== "ready") return;
    const token = new AbortController();
    abort.current = token;
    setMode("scan");
    setProgress(0);
    setError("");
    try {
      const result = await scan(
        v,
        clip.blob,
        token.signal,
        (n) => {
          if (!token.signal.aborted) setProgress(Math.min(0.999, n));
        },
        (play) => {
          if (!token.signal.aborted) setRetryPlayback(() => play);
        },
      );
      if (token.signal.aborted) return;
      setData(result);
      setPairs(result.pairs);
      setMode("results");
      const first = result.pairs.length
        ? reviewTime(result.pairs[0], result.duration)
        : 0;
      setSeconds(first);
      if (!result.needsNewPlayer) {
        v.muted = false;
        v.currentTime = first;
      }
    } catch (e) {
      if (!token.signal.aborted) {
        reset();
        setError(
          e instanceof Error ? e.message : "Analysis failed. Try another clip.",
        );
      }
    }
  }
  function cancelEdit() {
    if (draft) {
      setPairs(pairs.slice(0, -1));
      select(Math.max(0, pairs.length - 2));
    }
    setEdit(false);
    setDraft(false);
  }
  function editPair(p: Pair) {
    flashInput(p.flash.toFixed(3));
    boomInput(p.boom?.toFixed(3) ?? "");
    setInvalid("");
    setEdit(true);
  }
  function save() {
    if (!data) return;
    const flash = Number(flashText),
      boom = boomText.trim() ? Number(boomText) : undefined;
    if (
      !flashText.trim() ||
      !Number.isFinite(flash) ||
      flash < 0 ||
      flash >= data.duration ||
      soundField.current?.validity.badInput ||
      (boom !== undefined &&
        (!Number.isFinite(boom) || boom <= flash || boom > data.duration))
    ) {
      setInvalid(
        "Set the flash inside the clip and the sound after it, or leave sound blank.",
      );
      return;
    }
    const old = pairs[selected];
    const pair = { ...old, flash, boom, uncertain: false };
    if (Math.abs(old.flash - flash) > 0.001) {
      delete pair.source;
    }
    setPairs(pairs.map((p, i) => (i === selected ? pair : p)));
    setDraft(false);
    setEdit(false);
    seek(flash);
  }
  useEffect(() => {
    const c = graph.current;
    if (!data || !c) return;
    const ctx = c.getContext("2d")!,
      w = c.width,
      h = c.height;
    ctx.clearRect(0, 0, w, h);
    const { levels, duration } = data;
    let peak = 0.0001;
    for (const v of levels) peak = Math.max(v, peak);
    const pair = pairs[selected];
    if (pair?.boom !== undefined) {
      ctx.fillStyle = "#dbe5ff";
      ctx.fillRect(
        (pair.flash / duration) * w,
        0,
        ((pair.boom - pair.flash) / duration) * w,
        h,
      );
    }
    for (let i = 0; i < w; i += 6) {
      let high = 0;
      for (
        let n = Math.floor((i * levels.length) / w);
        n < ((i + 6) * levels.length) / w;
        n++
      )
        high = Math.max(high, levels[n] ?? 0);
      const y = 2 + Math.sqrt(high / peak) * h * 0.42;
      ctx.fillStyle = i / w < seconds / duration ? "#304ffe" : "#94a3b8";
      ctx.fillRect(i, h / 2 - y, 3, y * 2);
    }
    if (pair) {
      ctx.fillStyle = "#ed662c";
      ctx.fillRect((pair.flash / duration) * w, 0, 5, h);
      if (pair.boom !== undefined) {
        ctx.fillStyle = "#087e77";
        ctx.fillRect((pair.boom / duration) * w, 0, 5, h);
      }
    }
    ctx.fillStyle = "#131937";
    ctx.fillRect((seconds / duration) * w, 0, 3, h);
  }, [data, pairs, selected, seconds]);

  // A busy clip can have hundreds of results. Keep the current edit
  // accessible even when it was appended beyond the expanded rows.
  const rows = pairs.slice(0, shown).map((p, i) => ({ p, i }));
  if (selected >= shown && pairs[selected])
    rows.push({ p: pairs[selected], i: selected });
  return (
    <div
      className="min-h-dvh bg-[#f5f6fa] font-sans text-[#12182b] antialiased"
      style={{ paddingBottom: "calc(24px + env(safe-area-inset-bottom))" }}
    >
      <header className="mx-auto flex h-17 max-w-5xl items-center justify-between px-5 md:h-21 md:px-8">
        <div className="flex items-center gap-2 text-[23px] font-bold tracking-[-.05em]">
          <Mark />
          Burstline
        </div>
        <div className="flex items-center gap-2">
          <button
            className="flex min-h-11 items-center gap-2 px-2 text-sm font-medium cursor-pointer"
            aria-label="How it works"
            onClick={() => info.current?.showModal()}
          >
            <span className="grid size-5 place-content-center rounded-full border-[1.5px] text-xs font-bold">
              ?
            </span>
            <span className="hidden min-[360px]:inline">How it works</span>
          </button>
          <button
            className="grid size-11 cursor-pointer place-items-center rounded-full border border-slate-200 bg-white"
            aria-label="Measurement settings"
            onClick={() => settings.current?.showModal()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              width="21"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            >
              <path d="M4 7h3m5 0h8M4 17h8m5 0h3" />
              <circle cx="9.5" cy="7" r="2.5" />
              <circle cx="14.5" cy="17" r="2.5" />
            </svg>
          </button>
        </div>
      </header>
      <main
        className={
          mode === "results"
            ? "mx-auto max-w-5xl px-4 md:px-8"
            : "mx-auto max-w-[586px] px-4 pt-3 sm:pt-10"
        }
      >
        {mode === "pick" ? (
          <>
            <div className="mb-6 text-center">
              <h1 className="text-[clamp(1.7rem,6vw,2.4rem)] font-semibold tracking-[-.05em]">
                Firework distance
              </h1>
              <p className="mx-auto mt-2 max-w-[360px] text-[15px] leading-6 text-slate-600">
                Choose a recording to measure the distance to each burst using
                light and sound.
              </p>
            </div>
            <section
              id="drop"
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const file = e.dataTransfer?.files[0];
                if (file) choose(file, file.name);
              }}
              className={
                "overflow-hidden rounded-[24px] border bg-white shadow-[0_8px_28px_#1929560a] " +
                (drag
                  ? "border-blue-600 ring-4 ring-blue-100"
                  : "border-slate-200")
              }
            >
              <div className="relative h-40 overflow-hidden sm:h-51">
                <Artwork />
              </div>
              <div className="p-5 sm:p-7">
                <input
                  hidden
                  ref={picker}
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    if (f) choose(f, f.name);
                  }}
                />
                <button
                  id="pick"
                  className={action + " w-full text-[17px]"}
                  onClick={() => picker.current?.click()}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="21"
                    stroke="currentColor"
                    fill="none"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M12 16V3m-5 5 5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4" />
                  </svg>
                  Choose video
                </button>
                <p className="mt-3 text-center text-sm text-slate-500">
                  <span className="hidden sm:inline">
                    Or drop a file here ·{" "}
                  </span>
                  MOV, MP4 or WebM · Up to 10 min
                </p>
                <div className="my-5 border-t border-slate-100" />
                <button
                  id="demo"
                  className="flex w-full cursor-pointer items-center gap-3 text-left"
                  disabled={loading}
                  onClick={example}
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#edf0ff] text-[#304ffe]">
                    <svg viewBox="0 0 24 24" width="22" fill="currentColor">
                      <path d="M6 4Q6 2 8 3L21 11Q22 12 21 13L8 21Q6 22 6 20Z" />
                    </svg>
                  </span>
                  <span className="flex-1">
                    <strong className="block font-semibold">
                      {loading ? "Opening clip…" : "Try a sample video"}
                    </strong>
                    <span className="text-sm text-slate-500">
                      8 seconds · 3 simulated bursts
                    </span>
                  </span>
                  <span className="text-2xl text-slate-400">›</span>
                </button>
              </div>
            </section>
            {error && (
              <p
                role="alert"
                className="mt-4 rounded-xl bg-red-50 p-4 text-red-800"
              >
                {error}
              </p>
            )}
            <p className="mt-5 flex items-center justify-center gap-2 text-center text-[13px] text-slate-600">
              <svg
                width="16"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="1.7"
                fill="none"
              >
                <rect x="5" y="10" width="14" height="11" rx="3" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
              Your video stays on this device.
            </p>
          </>
        ) : (
          clip && (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight">
                  {clip.name}
                </h1>
                <button
                  className={subtle + " shrink-0 text-sm"}
                  onClick={reset}
                >
                  {mode === "scan" ? "Cancel" : "New video"}
                </button>
              </div>
              <div
                className={
                  mode === "results"
                    ? "grid items-start gap-4 md:grid-cols-[1.18fr_1fr]"
                    : "grid gap-4"
                }
              >
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white md:sticky md:top-4">
                  <div className="relative bg-[#0c1020]">
                    <video
                      key={data?.needsNewPlayer ? "playback" : "scan"}
                      ref={video}
                      className="block w-full object-contain"
                      style={{
                        height:
                          mode === "results"
                            ? "clamp(180px,32svh,440px)"
                            : "clamp(200px,40svh,420px)",
                      }}
                      src={clip.url}
                      preload="auto"
                      playsInline
                      muted={mode !== "results"}
                      controls={mode === "results"}
                      onLoadedMetadata={(e) => {
                        const el = e.currentTarget;
                        if (el !== video.current) return;
                        if (
                          !el.videoWidth ||
                          !Number.isFinite(el.duration) ||
                          el.duration > 600
                        ) {
                          if (mode === "results") {
                            setError(
                              "Video playback is unavailable. Your measurements are still here.",
                            );
                            return;
                          }
                          reset();
                          setError(
                            !el.videoWidth
                              ? "This browser can’t play the video. Try the original MOV in Safari or an H.264 MP4."
                              : "Choose a video up to 10 minutes long.",
                          );
                          return;
                        }
                        if (mode === "results") {
                          setError("");
                          el.currentTime = seconds;
                          resize((n) => n + 1);
                        } else setReady(true);
                      }}
                      onError={(e) => {
                        if (e.currentTarget !== video.current) return;
                        // Keep the results if the decoder fails when seeking
                        // or reopening the video for replay.
                        if (mode === "results") {
                          setError(
                            "Video playback is unavailable. Your measurements are still here.",
                          );
                          return;
                        }
                        reset();
                        setError(
                          "This video can’t play here. Try Safari for iPhone MOV files, or export as H.264 MP4.",
                        );
                      }}
                      onTimeUpdate={(e) => {
                        if (
                          mode === "results" &&
                          !error &&
                          e.currentTarget.readyState
                        )
                          setSeconds(e.currentTarget.currentTime);
                      }}
                      onSeeked={(e) => {
                        if (
                          mode === "results" &&
                          !error &&
                          e.currentTarget.readyState
                        )
                          setSeconds(e.currentTarget.currentTime);
                      }}
                    />
                    {mode === "results" && error && (
                      <div
                        role="alert"
                        className="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-[#0c1020] p-5 text-center text-sm text-white"
                      >
                        <p>{error}</p>
                        <button
                          className={action}
                          onClick={() => {
                            const v = video.current;
                            if (v) {
                              v.src = clip.url;
                              v.load();
                            }
                          }}
                        >
                          Retry playback
                        </button>
                      </div>
                    )}
                    {mode === "results" && !error && (
                      <Overlay
                        key={size}
                        video={video.current}
                        pairs={pairs}
                        seconds={seconds}
                        selected={selected}
                        distance={distance}
                      />
                    )}
                  </div>
                  {mode === "scan" ? (
                    <div className="p-5" role="status">
                      <div className="mb-3 flex justify-between font-semibold">
                        <span>Analyzing video</span>
                        <span>{Math.floor(progress * 100)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full bg-[#304ffe]"
                          style={{ width: progress * 100 + "%" }}
                        />
                      </div>
                      {retryPlayback ? (
                        <button
                          className={action + " mt-3 w-full"}
                          onClick={() => {
                            setRetryPlayback(null);
                            retryPlayback();
                          }}
                        >
                          Tap to start playback
                        </button>
                      ) : (
                        <p className="mt-3 text-sm text-slate-600">
                          Keep this tab open while the clip plays through.
                        </p>
                      )}
                    </div>
                  ) : mode === "ready" ? (
                    <div className="p-5">
                      <button
                        id="start"
                        disabled={!ready}
                        className={action + " w-full"}
                        onClick={start}
                      >
                        {ready ? "Analyze video" : "Opening video…"}
                      </button>
                      <p className="mt-3 text-center text-sm text-slate-600">
                        Analysis takes about as long as your clip.
                      </p>
                    </div>
                  ) : (
                    data && (
                      <div className="p-4">
                        <div className="relative">
                          <canvas
                            className="block h-14 w-full rounded-lg bg-slate-50"
                            ref={graph}
                            width="900"
                            height="120"
                          />
                          <input
                            type="range"
                            min="0"
                            step=".01"
                            max={data.duration}
                            value={seconds}
                            aria-label="Seek through video"
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-100"
                            onInput={(e) => seek(e.currentTarget.valueAsNumber)}
                          />
                        </div>
                        <div className="mt-2 flex items-center gap-3 text-xs font-medium tabular-nums">
                          <span className="text-orange-700">● Flash</span>
                          <span className="text-teal-700">● Sound</span>
                          <span className="ml-auto text-slate-600">
                            {time(seconds)} / {time(data.duration)}
                          </span>
                        </div>
                      </div>
                    )
                  )}
                </section>
                {mode === "results" && data && (
                  <section>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h2 className="text-[21px] font-semibold tracking-tight">
                        Bursts ({pairs.length})
                      </h2>
                      <button
                        className={subtle + " text-sm"}
                        onClick={() => settings.current?.showModal()}
                      >
                        {temp} °C · {feet ? "Feet" : "Meters"}
                      </button>
                    </div>
                    {!pairs.length && (
                      <p className="rounded-xl bg-white p-5 text-slate-600">
                        No clear flashes found. Pause at a flash and add it
                        manually.
                      </p>
                    )}
                    <div className="grid gap-2">
                      {rows.map(({ p, i }) => (
                        <article
                          key={i}
                          className={
                            "rounded-2xl border bg-white " +
                            (i === selected
                              ? "border-[#304ffe]"
                              : "border-slate-200")
                          }
                        >
                          <button
                            className="flex min-h-17 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
                            aria-pressed={i === selected}
                            onClick={() => {
                              if (draft && i !== selected) cancelEdit();
                              select(i);
                              if (!draft) setEdit(false);
                              showBurst(reviewTime(p, data.duration));
                            }}
                          >
                            <span
                              className={
                                "grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold " +
                                (selected === i
                                  ? "bg-[#304ffe] text-white"
                                  : "bg-slate-100 text-slate-600")
                              }
                            >
                              {i + 1}
                            </span>
                            <span className="flex-1 text-sm tabular-nums text-slate-600">
                              <span className="block font-medium text-slate-900">
                                {time(p.flash)}
                              </span>
                              {p.boom === undefined
                                ? "No boom found"
                                : (p.boom - p.flash).toFixed(2) + " s delay"}
                              {p.uncertain && (
                                <span className="text-amber-700"> · Check</span>
                              )}
                              {p.source?.kind === "diffuse" && (
                                <span className="block font-medium text-amber-800">
                                  Possibly off-screen
                                </span>
                              )}
                            </span>
                            <strong className="text-[21px] font-semibold tracking-tight tabular-nums">
                              {distance(p)}
                            </strong>
                          </button>
                          {i === selected &&
                            (edit ? (
                              <div className="px-4 pb-4">
                                <div className="grid grid-cols-2 gap-3">
                                  {(["Flash", "Sound"] as const).map(
                                    (label, j) => (
                                      <label
                                        className="text-sm text-slate-600"
                                        key={label}
                                      >
                                        {label} (s)
                                        <input
                                          ref={j ? soundField : undefined}
                                          type="number"
                                          step="any"
                                          inputMode="decimal"
                                          value={j ? boomText : flashText}
                                          onInput={(e) =>
                                            (j ? boomInput : flashInput)(
                                              e.currentTarget.value,
                                            )
                                          }
                                          className="mt-1 block min-h-11 w-full rounded-lg border border-slate-200 px-2 text-base text-slate-900"
                                        />
                                        <button
                                          className="min-h-11 cursor-pointer text-sm text-[#304ffe]"
                                          onClick={() =>
                                            (j ? boomInput : flashInput)(
                                              seconds.toFixed(3),
                                            )
                                          }
                                        >
                                          Use playhead
                                        </button>
                                      </label>
                                    ),
                                  )}
                                </div>
                                {invalid && (
                                  <p className="mb-3 text-sm text-red-700">
                                    {invalid}
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                  {!draft && (
                                    <button
                                      className="mr-auto min-h-11 px-1 text-sm text-red-700 cursor-pointer"
                                      onClick={() => {
                                        select(Math.max(0, i - 1));
                                        setPairs(
                                          pairs.filter((_, k) => k !== i),
                                        );
                                        setEdit(false);
                                      }}
                                    >
                                      Remove
                                    </button>
                                  )}
                                  <button
                                    className={subtle}
                                    onClick={cancelEdit}
                                  >
                                    Cancel
                                  </button>
                                  <button className={action} onClick={save}>
                                    Save
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex gap-2 px-4 pb-3">
                                <button
                                  className={subtle + " flex-1 text-sm"}
                                  onClick={() => {
                                    showBurst(p.flash);
                                    void video.current?.play().catch(() => {});
                                  }}
                                >
                                  Replay
                                </button>
                                <button
                                  className={subtle + " flex-1 text-sm"}
                                  onClick={() => editPair(p)}
                                >
                                  Edit timing
                                </button>
                              </div>
                            ))}
                        </article>
                      ))}
                    </div>
                    {pairs.length > rows.length && (
                      <button
                        className={subtle + " mt-3 w-full"}
                        onClick={() => show((n) => n + 60)}
                      >
                        Show more bursts
                      </button>
                    )}
                    {!edit && (
                      <button
                        className={subtle + " mt-3 w-full"}
                        onClick={() => {
                          setDraft(true);
                          const p = {
                            flash: Math.min(
                              seconds,
                              Math.max(0, data.duration - 0.1),
                            ),
                          };
                          setPairs([...pairs, p]);
                          select(pairs.length);
                          editPair(p);
                        }}
                      >
                        + Add burst at {time(seconds)}
                      </button>
                    )}
                    <p className="mt-4 text-sm leading-5 text-slate-600">
                      Distances are estimates. Check overlapping bursts and
                      echoes against the video.
                    </p>
                  </section>
                )}
              </div>
            </>
          )
        )}
      </main>
      <dialog
        ref={info}
        className="m-auto w-[min(90%,420px)] rounded-3xl p-6 text-[#12182b] backdrop:bg-slate-950/50"
      >
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <p className="mt-4 leading-6">
          Light reaches you almost instantly. At 20 °C sound takes about one
          second to travel 343 meters.
        </p>
        <p className="my-4 leading-6">
          Burstline pairs bright flashes with sharp sounds up to 10 seconds
          later. Each distance includes the height of the burst.
        </p>
        <p className="mb-4 leading-6">
          Numbered squares mark the likely sources. If only the ground or clouds
          light up, the burst may be off-screen. You can still check its timing.
        </p>
        <p className="mb-5 leading-6 text-slate-600">
          Start filming before the first flash. Use normal speed and keep the
          original sound. Tap a burst to replay or correct its timing.
        </p>
        <button
          className={action + " w-full"}
          onClick={() => info.current?.close()}
        >
          Got it
        </button>
      </dialog>
      <dialog
        onCancel={() => {
          if (!valid) setTemp("20");
        }}
        ref={settings}
        className="m-auto w-[min(90%,410px)] rounded-3xl p-6 text-[#12182b] backdrop:bg-slate-950/50"
      >
        <h2 className="text-2xl font-semibold tracking-tight">Measurements</h2>
        <label className="mt-5 block text-sm font-medium">
          Air temperature (°C)
          <input
            className="mt-1 block h-12 w-full rounded-xl border border-slate-300 px-3 text-base"
            type="number"
            min="-50"
            max="60"
            step="any"
            value={temp}
            onInput={(e) => setTemp(e.currentTarget.value)}
          />
        </label>
        {!valid && (
          <p className="mt-2 text-sm text-red-700">
            Use a temperature between −50 and 60 °C.
          </p>
        )}
        <div className="mt-5 mb-6 grid grid-cols-2 gap-2">
          {["Meters", "Feet"].map((unit, i) => (
            <button
              key={unit}
              aria-pressed={feet === !!i}
              className={subtle + (feet === !!i ? " ring-2 ring-blue-600" : "")}
              onClick={() => setFeet(!!i)}
            >
              {unit}
            </button>
          ))}
        </div>
        <button
          className={action + " w-full"}
          disabled={!valid}
          onClick={() => settings.current?.close()}
        >
          Done
        </button>
      </dialog>
    </div>
  );
}
