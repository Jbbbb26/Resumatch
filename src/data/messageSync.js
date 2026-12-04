// Realtime events and HTTP responses can arrive out of order. A read receipt
// only moves from null to a timestamp, so an older response must not erase it.
export function mergeMessages(current, incoming) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    if (!message?.id) continue;
    const previous = byId.get(message.id);
    byId.set(message.id, {
      ...previous,
      ...message,
      read_at: message.read_at || previous?.read_at || null,
    });
  }
  return [...byId.values()].sort((left, right) => {
    const byTime = (Date.parse(left.created_at) || 0) - (Date.parse(right.created_at) || 0);
    return byTime || String(left.id).localeCompare(String(right.id));
  });
}

export const isOwnMessage = (message, userId) => Boolean(userId) && message?.sender_id === userId;
