// 自有渠道与社区渠道缺图标的几个供应商的图标（64px SVG data URI，自绘）。
const svg = (from, to, glyph, size = 34) => {
  const body = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#g)"/><text x="32" y="33" font-family="-apple-system,Segoe UI,Roboto,Noto Sans CJK SC,sans-serif" font-size="${size}" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="central">${glyph}</text></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(body).toString("base64")}`
}

export const OWN_ICONS = {
  "dsh-gemini": svg("#4E8CFF", "#8A5CF6", "✦", 32),
  "dsh-today": svg("#FF7A45", "#F5222D", "T"),
  "dsh-today-intl": svg("#13C2C2", "#1677FF", "T"),
  "hub-today-intl": svg("#13C2C2", "#1677FF", "T"),
  "today-intl": svg("#13C2C2", "#1677FF", "T"),
  "dsh-modelscope": svg("#7B5CFF", "#5B3DF5", "M"),
  "dsh-modelscope-intl": svg("#3B82F6", "#1D4ED8", "M"),
  "dsh-qiniu": svg("#1677FF", "#0958D9", "七", 30),
  "dsh-baizhi": svg("#5B6CFF", "#2F3AB2", "百", 30),
  "hub-qwenwork-intl": svg("#7C4DFF", "#5E35B1", "通", 30),
  "qwenwork-intl": svg("#7C4DFF", "#5E35B1", "通", 30),
  "hub-marvis": svg("#2F80ED", "#1B4FBF", "M"),
  "marvis": svg("#2F80ED", "#1B4FBF", "M"),
}
