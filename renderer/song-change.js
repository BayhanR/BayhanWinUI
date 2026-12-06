const card = document.querySelector("main");
const cover = document.querySelector("#cover");
const coverBox = document.querySelector(".cover");
const song = document.querySelector("#song");
const artist = document.querySelector("#artist");
let motion = true, turn = 0;
function animate(target, frames, duration, easing, delay = 0) {
  target.getAnimations().forEach(animation => animation.cancel());
  return motion ? target.animate(frames, { duration, easing, delay, fill: "both" }) : null;
}
function draw(track) {
  song.textContent = track.title;
  artist.textContent = track.artist;
  cover.hidden = !track.art;
  if (track.art) cover.src = track.art;
  else cover.removeAttribute("src");
}
// the song that was playing shows first; its cover turns away like a page and the new one turns in,
// while the old name slides up and out and the new one comes up from below
async function change(from, track) {
  const mine = ++turn;
  // the same song with its cover come late: only the cover turns
  const sameSong = from.title === track.title && from.artist === track.artist;
  const lines = sameSong ? [] : [song, artist];
  draw(from);
  const wait = ms => new Promise(done => setTimeout(done, ms));
  if (!sameSong) await wait(380);
  if (mine !== turn) return;
  const easeIn = "cubic-bezier(.55,0,.8,.3)";
  const outCover = animate(coverBox, [{ transform: "perspective(240px) rotateY(0)" }, { transform: "perspective(240px) rotateY(-90deg) scale(.86)", filter: "brightness(.4)" }], 230, easeIn);
  for (const line of lines) animate(line, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-9px)" }], 200, easeIn);
  await (outCover?.finished.catch(() => {}) ?? wait(0));
  if (mine !== turn) return;
  draw(track);
  animate(coverBox, [{ transform: "perspective(240px) rotateY(90deg) scale(.86)", filter: "brightness(.4)" }, { transform: "perspective(240px) rotateY(-8deg)", offset: .75 }, { transform: "none", filter: "none" }], 420, "cubic-bezier(.2,.8,.3,1)");
  if (sameSong) return;
  animate(song, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], 320, "cubic-bezier(.2,.9,.3,1.1)");
  animate(artist, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], 320, "cubic-bezier(.2,.9,.3,1.1)", 50);
}
window.songChange.onTrack(track => {
  motion = track.motion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.classList.toggle("still", !motion);
  const fresh = !card.classList.contains("visible");
  card.classList.add("visible");
  if (fresh) animate(card, [{ opacity: 0, transform: "translateY(-8px) scale(.92)" }, { opacity: 1, transform: "none" }], 320, "cubic-bezier(.19,.85,.3,1.15)");
  // a card already up turns over from what it shows; a new card from the song before, if there was one
  const shown = fresh ? track.from : { title: song.textContent, artist: artist.textContent, art: cover.hidden ? "" : cover.src };
  if (motion && shown?.title && (shown.title !== track.title || shown.art !== track.art)) change(shown, track);
  else {
    turn++;
    draw(track);
    if (fresh) animate(coverBox, [{ transform: "perspective(240px) rotateY(80deg)", opacity: 0 }, { transform: "none", opacity: 1 }], 420, "cubic-bezier(.2,.9,.3,1.2)");
  }
});
window.songChange.onExit(() => {
  turn++;
  card.classList.remove("visible");
  animate(card, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px) scale(.94)" }], 180, "ease-in");
});
