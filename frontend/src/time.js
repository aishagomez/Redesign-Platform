export function formatRelative(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  const abs = Math.abs(seconds);
  let relative = "just now";
  if (abs >= 60 && abs < 3600) relative = `${Math.round(abs / 60)} min ago`;
  else if (abs >= 3600 && abs < 86400) relative = `${Math.round(abs / 3600)} h ago`;
  else if (abs >= 86400) relative = `${Math.round(abs / 86400)} d ago`;
  if (seconds < -30) relative = relative.replace(" ago", " from now");
  return { relative, absolute: date.toLocaleString() };
}

export function formatDuration(start, end) {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

