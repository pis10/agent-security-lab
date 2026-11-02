/**开关：label 只给读屏，页面上的说明由调用方排版。 */
export function Switch({
  checked,
  disabled,
  label,
  onClick,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={`relative w-10 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50 ${checked ? "bg-ok" : "bg-line-strong"}`}
    >
      <span className="sr-only">{label}</span>
      <span
        aria-hidden
        className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-raise transition-all ${checked ? "left-5" : "left-1"}`}
      />
    </button>
  );
}
