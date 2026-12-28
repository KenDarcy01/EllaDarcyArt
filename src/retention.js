// Customers are told their photos are deleted three months after the order is finished.
export const KEEP_PHOTOS_MONTHS = 3;

export function photosDue(order, now = new Date()) {
  if (!order.done_at) return false;
  const due = new Date(order.done_at);
  due.setMonth(due.getMonth() + KEEP_PHOTOS_MONTHS);
  return due <= now;
}
