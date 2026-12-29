/**
 * The 44 px amber cross, 4 px arms on a 10 px `--board-bg` outline, fixed at the map centre. The
 * outline stops where the arms do, so the 8 px gap at the centre stays clear.
 */
export function Crosshair() {
  return (
    <svg
      data-testid="crosshair"
      aria-hidden="true"
      width="50"
      height="50"
      viewBox="-3 -3 50 50"
      className="pointer-events-none absolute top-1/2 left-1/2 z-[500] -translate-1/2"
    >
      <path d="M22 -3V18M22 26V47M-3 22H18M26 22H47" stroke="var(--board-bg)" strokeWidth="10" />
      <path d="M22 0V18M22 26V44M0 22H18M26 22H44" stroke="var(--amber)" strokeWidth="4" />
    </svg>
  );
}
