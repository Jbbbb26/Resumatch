export function seenAgo(iso, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'Seen just now';
  if (minutes < 60) return `Seen ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Seen ${hours}h ago`;
  return `Seen ${new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

export function messageDivider(previous, current) {
  if (!previous) return 'day';
  if (new Date(previous).toDateString() !== new Date(current).toDateString()) return 'day';
  return new Date(current) - new Date(previous) >= 30 * 60000 ? 'time' : null;
}
