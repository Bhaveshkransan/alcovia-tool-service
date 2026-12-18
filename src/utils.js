
export function normalizeId(value) {
  return value.trim().toUpperCase();
}

export function normalizeName(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizeDate(value) {
  if (typeof value !== 'string') {
    return null;
  }

  let date = value.trim();

  const match = date.match(
    /^(\d{2})\/(\d{2})\/(\d{4})$/
  );

  if (match) {
    const [, day, month, year] = match;
    date = `${year}-${month}-${day}`;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  if (!Number.isFinite(parsed.getTime())) {
    return null;
  }

  if (parsed.toISOString().slice(0, 10) !== date) {
    return null;
  }

  return date;
}
