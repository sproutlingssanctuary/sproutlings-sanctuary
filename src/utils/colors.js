// Bright colours that all keep white initials easy to read
const KID_COLORS = ['#1F6F9F', '#B83A6B', '#2D7A5F', '#7A4FA3', '#B5470F', '#4B7A1E', '#8A6100', '#A23B3B'];
const DEFAULTS = ['#3a8c6e', '#2d7a5f']; // "no colour chosen"

export function childColor(child) {
  const own = (child.color || '').toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(own) && !DEFAULTS.includes(own)) return own;
  return KID_COLORS[Number(child.child_id ?? child.id ?? 0) % KID_COLORS.length];
}

export function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#1A2E24' : '#fff';
}
