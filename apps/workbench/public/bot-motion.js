// Short reactions only. The task remains the sole source of status and progress.
const lengths = { greet: 870, running: 1700, waiting: 1000, review: 950 };
const pulse = (t, center, width) => Math.exp(-(((t - center) / width) ** 2));

function pose(action, t, direction) {
  const envelope = Math.sin(Math.PI * t) ** 2;
  const spring = Math.exp(-5 * t) * Math.sin(4 * Math.PI * t) * (1 - t);
  let angle = 0, lift = 0, squash = 0, gaze = 0, pitch = 0;
  if (action === "running") {
    gaze = -Math.sin(t * 4 * Math.PI) * envelope;
    angle = gaze * 4;
    pitch = envelope;
    lift = 1.3 * Math.sin(t * 6 * Math.PI) * envelope;
  } else if (action === "waiting") {
    angle = 11 * envelope;
    gaze = .75 * envelope;
    pitch = -envelope;
  } else if (action === "review") {
    lift = -4.5 * pulse(t, .38, .13) + 1.8 * pulse(t, .16, .065);
    squash = .13 * pulse(t, .16, .065) - .07 * pulse(t, .34, .11) + .08 * pulse(t, .56, .08);
    pitch = .9 * pulse(t, .57, .09);
    angle = 6 * spring;
  } else {
    gaze = direction * envelope;
    angle = direction * (9 * envelope + 10 * spring);
    lift = -3 * spring;
    pitch = -.6 * envelope;
  }
  // Shorten the horizontal axis as the eyes turn away from the viewer.
  const yaw = .38 * gaze;
  const lids = 1 - .89 * pulse(t, action === "review" ? .56 : .28, 48 / lengths[action]);
  return {
    body: "translateY(" + lift + "px) rotate(" + angle + "deg) scale(" + (1 + squash / 2) + "," + (1 - squash) + ")",
    eyes: "translate(" + 8 * Math.sin(yaw) + "px," + 1.8 * pitch + "px) scale(" + Math.cos(yaw) + "," + lids + ")",
  };
}

export function createBotMotion() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const playing = new Set();
  let room, previous = new Map(), reaction;
  function stop() {
    for (const animation of playing) animation.cancel();
    playing.clear();
    reaction = null;
  }
  reduce.addEventListener("change", stop);
  document.addEventListener("visibilitychange", stop);

  function play(face, action, direction = 1, elapsed = 0) {
    const duration = lengths[action];
    if (!face || !duration || elapsed >= duration || reduce.matches || document.hidden) return;
    const samples = Array.from({ length: 61 }, (_, i) => pose(action, i / 60, direction));
    for (const track of ["body", "eyes"]) {
      const target = face.querySelector("[data-motion-" + track + "]");
      if (!target) continue;
      for (const a of target.getAnimations()) if (playing.has(a)) a.cancel();
      const animation = target.animate({ transform: samples.map(s => s[track]) }, duration);
      animation.id = "daily-" + action;
      animation.currentTime = elapsed;
      playing.add(animation);
      animation.onfinish = animation.oncancel = () => playing.delete(animation);
    }
  }

  // Only the large invitation, the editor and the single hovered row respond.
  document.addEventListener("pointerover", event => {
    const area = event.target.closest(".timeline .emptyicon, .desk-room, #portraitPreview");
    if (!area || area.contains(event.relatedTarget) || event.pointerType === "touch") return;
    const face = area.querySelector("[data-bot-portrait]");
    if (!face) return;
    const bounds = face.getBoundingClientRect();
    play(face, "greet", event.clientX < bounds.left + bounds.width / 2 ? -1 : 1);
  });
  return {
    preview: () => play(document.querySelector("#portraitPreview"), "review"),
    sync(scope) {
      // Workbench snapshots replace the DOM. Resume a short clip at its old time,
      // never replay historic deliveries when returning to a conversation.
      const cards = document.querySelectorAll("#main .timeline .taskcard[data-motion]");
      const next = new Map(), now = performance.now();
      if (room !== scope || !scope) reaction = null;
      for (const card of cards) {
        const {id, motion, version} = card.dataset;
        const state = motion + "/" + version;
        next.set(id, state);
        if (room === scope && scope && previous.get(id) !== state) {
          if (reaction?.id === id) reaction = null;
          if (Object.hasOwn(lengths, motion) && !reduce.matches && !document.hidden)
            reaction = {id, motion, start: now};
        }
      }
      room = scope;
      previous = next;
      if (!reaction) return;
      const elapsed = now - reaction.start;
      if (!next.has(reaction.id) || elapsed >= lengths[reaction.motion]) {
        reaction = null;
        return;
      }
      const current = [...cards].find(card => card.dataset.id === reaction.id);
      play(current.querySelector("[data-bot-portrait]"), reaction.motion, 1, elapsed);
    },
  };
}
