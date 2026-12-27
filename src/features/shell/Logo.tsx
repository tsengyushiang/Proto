/** A P for Proto, with a comment pinned in its bowl. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" role="img" aria-label="Proto">
      <rect width="32" height="32" rx="8" fill="#7c3aed" />
      <path
        d="M10.5 25.5v-19h7.5a6.75 6.75 0 0 1 0 13.5h-7.5"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="13.25" r="2.75" fill="#fbbf24" />
    </svg>
  )
}
