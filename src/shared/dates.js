// A case date is a calendar day. A timestamp's time zone must not move it.
export function formatCaseDate(value, date1904 = false) {
  const text = String(value ?? "").trim();
  if (typeof value === "number" || /^\d{5}(?:\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(value));
    // Excel's 1900 calendar includes a fictitious February 29 at serial 60.
    if (serial < 0 || (!date1904 && (serial === 0 || serial === 60))) return "";
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
    const days = !date1904 && serial > 60 ? serial - 1 : serial;
    const date = new Date(epoch + days * 86400000);
    if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999)
      return "";
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;
  }

  const day = text.split(/[T\s](?=\d{1,2}:)/, 1)[0];
  const us = day.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  const iso = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!us && !iso) return "";
  const month = Number(us ? us[1] : iso[2]);
  const date = Number(us ? us[2] : iso[3]);
  let year = Number(us ? us[3] : iso[1]);
  if (us?.[3].length === 2) year += year < 70 ? 2000 : 1900;
  const check = new Date(Date.UTC(year, month - 1, date));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date
  )
    return "";
  if (us?.[3].length === 4) return day;
  return `${month}/${date}/${year}`;
}
