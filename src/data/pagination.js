export const DEFAULT_PAGE_SIZE = 20;

export function paginationParams(page, pageSize, maxPageSize = 100) {
  const safePage = Number.isSafeInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1;
  const requestedSize = Number(pageSize);
  const safeSize = Number.isSafeInteger(requestedSize) && requestedSize > 0
    ? Math.min(requestedSize, maxPageSize) : DEFAULT_PAGE_SIZE;
  return { page: safePage, pageSize: safeSize, from: (safePage - 1) * safeSize, to: safePage * safeSize - 1 };
}
