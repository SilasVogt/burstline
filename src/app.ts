import {
  burstAt,
  metres,
  reviewTime,
  type Pair,
} from "../lakebed/shared/signal";
import { burstSquare } from "../lakebed/shared/flash-source";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const dialog = document.querySelector("dialog")!;
el("info").onclick = () => dialog.showModal();
el("close").onclick = () => dialog.close();
const file = el<HTMLInputElement>("file"),
  drop = el("drop"),
  video = document.querySelector("video")!,
  canvas = document.querySelector("canvas")!,
  temp = el<HTMLInputElement>("temp");
let pairs: Pair[] = [],
  duration = 0,
  levels: Float32Array = new Float32Array(),
  selected = 0,
  url = "",
  controller: AbortController;
drop.onclick = (e) => {
  if (e.target !== file) file.click();
};
file.onchange = () => {
  if (file.files?.[0]) start(file.files[0]);
};
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add("over");
};
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  if (e.dataTransfer?.files[0]) start(e.dataTransfer.files[0]);
};
el("demo").onclick = () => start();
function screen(name: string) {
  for (const id of ["home", "busy", "results"]) el(id).hidden = id !== name;
  window.scrollTo(0, 0);
}
const still = el<HTMLImageElement>("still");
let showFrame = () => {};
let snapshot: AbortController | undefined;
let playhead = 0;
function seek(t: number) {
  playhead = t;
  if (!video.error) video.currentTime = t;
  draw();
}
function reset() {
  playhead = 0;
  video.hidden = false;
  snapshot?.abort();
  showFrame = () => {};
  still.hidden = true;
  still.removeAttribute("src");
  video.onloadedmetadata = null;
  video.onerror = null;
  pairs = [];
  levels = new Float32Array();
  duration = 0;
  el("list").replaceChildren();
  controller?.abort();
  video.pause();
  video.removeAttribute("src");
  video.load();
  URL.revokeObjectURL(url);
  file.value = "";
  screen("home");
}
document
  .querySelectorAll<HTMLButtonElement>(".reset")
  .forEach((button) => (button.onclick = reset));
async function start(upload?: File) {
  if (controller) reset();
  controller = new AbortController();
  const signal = controller.signal;
  screen("busy");
  el("error").textContent = "";
  const progress = document.querySelector("progress")!;
  progress.value = 0;
  el("phase").textContent = "Opening video…";
  try {
    const { analyze, stillFrame } = await import("./analyze");
    const blob =
      upload ?? (await (await fetch("/demo.mp4", { signal })).blob());
    const result = await analyze(
      blob,
      (value) => {
        if (signal.aborted || value - progress.value < 0.003) return;
        progress.value = value;
        el("phase").textContent =
          value < 0.25 ? "Listening for booms…" : "Looking for flashes…";
      },
      signal,
    );
    if (signal.aborted) return;
    ({ duration, levels, pairs } = result);
    selected = 0;
    el("source").textContent =
      upload?.name ?? "Sample video · simulated bursts";
    el("fallback").hidden = true;
    showFrame = async () => {
      snapshot?.abort();
      still.hidden = true;
      const pair = pairs[selected];
      if (!pair || signal.aborted || el("fallback").hidden) return;
      const token = (snapshot = new AbortController()).signal;
      try {
        const src = await stillFrame(blob, reviewTime(pair, duration), token);
        if (src && !token.aborted) {
          still.src = src;
          still.hidden = false;
          marker();
        }
      } catch {
        if (!token.aborted)
          el("fallback").textContent =
            "Preview unavailable. Use the timing chart to review matches.";
      }
    };
    const fallback = () => {
      if ((!video.videoWidth || video.error) && !signal.aborted) {
        video.hidden = !!video.error;
        el("fallback").hidden = false;
        el("fallback").textContent =
          "Video playback unavailable. Select a burst to see a still frame.";
        showFrame();
      }
      marker();
    };
    video.onloadedmetadata = fallback;
    video.onerror = fallback;
    video.src = url = URL.createObjectURL(blob);
    screen("results");
    render();
  } catch (err) {
    if (signal.aborted) return;
    reset();
    el("error").textContent =
      err instanceof Error && /^(Choose|This browser)/.test(err.message)
        ? err.message
        : "Couldn’t read this video. Try a normal-speed MP4 or MOV with audio.";
    console.warn(err);
  }
}
function draw() {
  if (!duration) return;
  const ctx = canvas.getContext("2d")!,
    w = canvas.width;
  ctx.clearRect(0, 0, w, 160);
  ctx.fillStyle = "#6894aa";
  let peak = 0.0001;
  for (const l of levels) peak = Math.max(peak, l);
  for (let i = 0; i < w; i += 3) {
    let v = 0;
    for (
      let j = Math.floor((i * levels.length) / w);
      j < ((i + 3) * levels.length) / w;
      j++
    )
      v = Math.max(v, levels[j] ?? 0);
    const h = 2 + 68 * Math.sqrt(v / peak);
    ctx.fillRect(i, 80 - h, 2, h * 2);
  }
  pairs.forEach(({ flash, boom }, i) => {
    ctx.globalAlpha = i === selected ? 1 : 0.4;
    ctx.fillStyle = "#ff855f";
    ctx.fillRect((flash / duration) * w, 5, 4, 150);
    ctx.fillStyle = "#6ddfd6";
    if (boom !== undefined) ctx.fillRect((boom / duration) * w, 5, 4, 150);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = "white";
  ctx.fillRect((playhead / duration) * w, 0, 2, 160);
  document.querySelector("output")!.textContent =
    playhead.toFixed(2) + " / " + duration.toFixed(2) + " s";
}
function marker() {
  const tag = el("marker");
  const box = el("burst-box");
  box.hidden = true;
  const burst = pairs[still.hidden ? burstAt(pairs, playhead) : selected];
  tag.hidden = true;
  const target = still.hidden ? video : still;
  const width = still.hidden ? video.videoWidth : still.naturalWidth;
  const height = still.hidden ? video.videoHeight : still.naturalHeight;
  if (!burst?.source || !width || !height || target.hidden) return;
  const distance =
    burst.boom !== undefined && temp.value && temp.validity.valid
      ? metres(burst, temp.valueAsNumber) + " m"
      : "No distance";
  if (burst.source.kind === "visible") {
    const square = burstSquare(
      burst.source,
      width,
      height,
      target.clientWidth,
      target.clientHeight,
    );
    box.style.left = square.left + "px";
    box.style.top = square.top + "px";
    box.style.width = box.style.height = square.side + "px";
    box.hidden = false;
    tag.style.left = square.labelX + "px";
    tag.style.top = square.labelY + "px";
    tag.style.transform = square.above
      ? "translate(-50%, -100%)"
      : "translateX(-50%)";
    tag.textContent = distance;
  } else {
    tag.style.left = "50%";
    tag.style.top = "12px";
    tag.style.transform = "translateX(-50%)";
    tag.textContent = "Possibly off-screen · " + distance;
  }
  tag.hidden = false;
}
still.onload = marker;
video.ontimeupdate = () => {
  if (!video.error && video.readyState && Number.isFinite(video.currentTime))
    playhead = video.currentTime;
  draw();
  marker();
};

window.onresize = marker;
canvas.onclick = (e) => {
  seek(
    Math.min(
      duration,
      Math.max(0, (e.offsetX / canvas.clientWidth) * duration),
    ),
  );
};
function render() {
  showFrame();
  el("count").textContent = pairs.length
    ? pairs.length + " burst" + (pairs.length === 1 ? "" : "s") + " to review"
    : "No clear matches";
  const list = el("list");
  list.replaceChildren();
  pairs.forEach((pair, index) => {
    const article = document.createElement("article");
    const active = index === selected;
    article.classList.toggle("active", active);
    article.innerHTML =
      "<button><span>Burst " +
      (index + 1) +
      '</span><span class="delay"></span><strong></strong></button>';
    article.querySelector("button")!.onclick = () => {
      selected = index;
      seek(reviewTime(pair, duration));
      render();
      el("player").scrollIntoView({ block: "nearest" });
    };
    if (active) {
      const edit = document.createElement("div");
      edit.className = "edit";
      for (const key of ["flash", "boom"] as const) {
        const label = document.createElement("label");
        label.textContent = key === "flash" ? "Flash (s) " : "Sound (s) ";
        const field = document.createElement("input");
        field.type = "number";
        field.step = "0.001";
        field.min = "0";
        field.max = String(duration);
        field.value = pair[key]?.toFixed(3) ?? "";
        field.onchange = () => {
          if (key === "boom" && !field.value && !field.validity.badInput) {
            delete pair.boom;
            measure();
            draw();
            return;
          }
          const t = field.valueAsNumber;
          if (
            t >= 0 &&
            t <= duration &&
            (key === "flash" ? t < (pair.boom ?? duration) : t > pair.flash)
          ) {
            pair[key] = t;
            pair.uncertain = false;
            if (key === "flash") {
              delete pair.source;
              showFrame();
            }
            seek(t);
            measure();
            draw();
          } else field.value = pair[key]?.toFixed(3) ?? "";
        };
        label.append(field);
        edit.append(label);
      }
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.onclick = () => {
        pairs.splice(index, 1);
        selected = Math.max(index - 1, 0);
        render();
      };
      edit.append(remove);
      article.append(edit);
    }
    list.append(article);
  });
  measure();
  draw();
}
function measure() {
  marker();
  document.querySelectorAll("article").forEach((a, i) => {
    const pair = pairs[i];
    const delay =
      pair.boom === undefined
        ? "No boom found"
        : (pair.boom - pair.flash).toFixed(2) +
          " s" +
          (pair.uncertain ? " · Check" : "");
    a.querySelector(".delay")!.textContent =
      pair.source?.kind === "diffuse"
        ? delay + " · Possibly off-screen"
        : delay;
    a.querySelector("strong")!.textContent =
      pair.boom !== undefined && temp.value && temp.validity.valid
        ? metres(pair, temp.valueAsNumber) + " m"
        : "—";
  });
}
temp.oninput = measure;
el("add").onclick = () => {
  const flash = Math.min(playhead, Math.max(0, duration - 0.1));
  selected = pairs.push({ flash }) - 1;
  render();
  el("list").scrollTop = el("list").scrollHeight;
};
