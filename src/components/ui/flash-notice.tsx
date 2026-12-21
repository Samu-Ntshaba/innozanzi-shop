/**
 * Renders the outcome of a redirect-after-submit (`?status=…&message=…`).
 * Every partner/admin POST route reports its result this way; a page that
 * does not render it leaves the user guessing whether their action worked.
 */
export function FlashNotice({
  status,
  message,
  successes,
  className = "",
}: {
  status?: string | string[];
  message?: string | string[];
  /** Map of success status → friendly confirmation text. */
  successes: Record<string, string>;
  className?: string;
}) {
  const value = Array.isArray(status) ? status[0] : status;
  const detail = (Array.isArray(message) ? message[0] : message)?.slice(0, 300);
  if (!value) return null;
  if (value === "error") {
    return (
      <div className={`rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-900 ${className}`} role="alert">
        {detail || "That action could not be completed. Please check the details and try again."}
      </div>
    );
  }
  const success = successes[value];
  if (!success) return null;
  return (
    <div className={`rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900 ${className}`} role="status">
      {success}
      {detail ? <span className="mt-1 block font-normal">{detail}</span> : null}
    </div>
  );
}
