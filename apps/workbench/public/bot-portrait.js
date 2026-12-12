// Only paths and colours from this module can reach the inline SVG.
export const shapes = ["星环", "花瓣", "方舱", "双峰", "日芒", "水滴"];
export const tones = ["墨黑", "海蓝", "朱橙", "松绿", "鸢紫", "琥珀", "莓红", "青碧"];
const ink = ["var(--ink)", "#325cec", "#ec5331", "#15795e", "#7761d9", "#bd6706", "#c53567", "#008296"];
const outlines = [
  '<circle cx="20" cy="20" r="15.5"/><path d="M6 22C-9 40 47 20 34 16" fill="none" stroke="currentColor" stroke-width="2.5"/>',
  '<path d="M20 5C28-1 36 7 34 14C42 19 38 29 32 30C31 38 22 40 17 35C10 39 3 33 5 26C-1 20 2 12 9 11C10 4 16 2 20 5Z"/>',
  '<path d="M18 10V6a3 3 0 1 1 4 0v4h4q10 0 10 10v5q0 10-10 10H14Q4 35 4 25v-5q0-10 10-10Z"/><rect x="1" y="18" width="38" height="10" rx="4"/>',
  '<path d="M4 17 7 5Q8 1 12 4l7 5h3l7-5q4-3 5 2l2 12q4 18-16 18T4 17Z"/>',
  '<path d="m20 1 4 6 7-3v8h7l-4 7 5 5-7 3 1 8-8-2-5 6-5-6-8 2 1-8-7-3 5-5-4-7h7V4l7 3Z"/>',
  '<path d="M26 2C29 11 36 12 36 22A16 16 0 1 1 4 22C4 13 15 5 26 2Z"/>'
];
const defaults = new Map([
  ["研究助手", [0, 0]], ["写作助手", [1, 2]], ["资料归档员", [2, 1]],
  ["fde-lead", [4, 4]], ["fde-evidence", [5, 7]], ["fde-delivery", [3, 0]], ["fde-review", [0, 3]],
]);
export function appearance(profile = {}) {
  const seed = profile.marketRole || profile.id || profile.name || "";
  let hash = 17;
  for (const c of seed) hash = (Math.imul(hash, 31) + c.codePointAt(0)) >>> 0;
  const [s, t] = defaults.get(seed) || defaults.get(profile.name) ||
    [hash % shapes.length, (hash >>> 6) % tones.length];
  return {
    shape: shapes.includes(profile.shape) ? profile.shape : shapes[s],
    tone: tones.includes(profile.tone) ? profile.tone : tones[t],
  };
}

export function portrait(profile, size = "botface") {
  const {shape, tone} = appearance(profile);
  const i = shapes.indexOf(shape);
  const eyes = i === 3
    ? '<path d="M12 19q3-5 6 0m4 0q3-5 6 0" fill="none" stroke="' + (tone === tones[0] ? "var(--paper)" : "white") + '" stroke-width="2.5"/>'
    : '<rect x="13" y="14" rx="2.3" width="4.6" height="9"/><rect x="22.4" y="14" rx="2.3" width="4.6" height="9"/>';
  return '<span class="' + size + '" data-bot-portrait aria-hidden="true">' +
    '<svg viewBox="0 0 40 40" focusable="false" color="' + ink[tones.indexOf(tone)] + '">' +
    '<g data-motion-body><g fill="currentColor" stroke="none">' + outlines[i] + '</g>' +
    (i === 0 ? '<path d="M4 29Q21 30 36 17" stroke="var(--paper)" stroke-width="2" fill="none"/>' : "") +
    '<g stroke="none" fill="' + (tone === tones[0] ? "var(--paper)" : "white") + '" transform="translate(0 ' + [-1.5,1,4,3,2,3][i] + ')">' + '<g data-motion-eyes>' + eyes + '</g></g></g></svg></span>';
}


export function portraitEditor(look) {
  function options(name, title, values, sample) {
    return '<fieldset><legend>' + title + '</legend>' + values.map((value, i) =>
      '<label title="' + value + '"><input type="radio" name="' + name +
      '" aria-label="' + value + '" value="' + value + '"' +
      (look[name] === value ? ' checked' : '') + '>' + sample(value, i) + '</label>'
    ).join("") + '</fieldset>';
  }
  return '<div class="portrait-editor"><div id="portraitPreview">' + portrait(look) + '</div><div>' +
    options("shape", "头像形状", shapes, shape => portrait({ shape, tone: tones[0] })) +
    options("tone", "头像颜色", tones, (_, i) =>
      '<span class="tone-dot"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="none" fill="' + ink[i] + '"/></svg></span>') +
    '</div></div>';
}
