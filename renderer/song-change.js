const card = document.querySelector("main");
const cover = document.querySelector("#cover");
let motion = true;
function animate(frames, duration, easing) {
  card.getAnimations().forEach(animation => animation.cancel());
  if (motion && !matchMedia("(prefers-reduced-motion: reduce)").matches) card.animate(frames, { duration, easing });
}
window.songChange.onTrack(track => {
  document.querySelector("#song").textContent = track.title;
  document.querySelector("#artist").textContent = track.artist;
  cover.hidden = !track.art;
  if (track.art) cover.src = track.art;
  else cover.removeAttribute("src");
  motion = track.motion;
  card.classList.add("visible");
  animate([{ opacity: 0, transform: "translateY(-5px) scale(.86)" }, { opacity: 1, transform: "none" }], 310, "cubic-bezier(.19,.85,.3,1)");
});
window.songChange.onExit(() => {
  card.classList.remove("visible");
  animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-4px) scale(.92)" }], 180, "ease-in");
});
