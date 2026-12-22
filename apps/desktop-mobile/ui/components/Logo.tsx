type LogoProps = {
  size?: number;
  title?: string;
};

const MARK_WIDTH = 682;
const MARK_HEIGHT = 973;

/** PXM mark: violet blade beside a diamond-cut octagonal ring. Inherits currentColor and the active theme accent. */
export function Logo({ size = 28, title }: LogoProps) {
  const width = (size * MARK_WIDTH) / MARK_HEIGHT;
  return (
    <svg
      width={width}
      height={size}
      viewBox={`0 0 ${MARK_WIDTH} ${MARK_HEIGHT}`}
      fill="none"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="currentColor"
        d="M168 93 L261 0 H451.52 A76 76 0 0 1 505.26 22.26 L659.74 176.74 A76 76 0 0 1 682 230.48 V451.52 A76 76 0 0 1 659.74 505.26 L505.26 659.74 A76 76 0 0 1 451.52 682 H261 L168 589 Z M341 170.5 L511.5 341 L341 511.5 L170 341 Z"
      />
      <path fill="var(--accent)" d="M170 28 V803 L0 973 V198 Z" />
    </svg>
  );
}
