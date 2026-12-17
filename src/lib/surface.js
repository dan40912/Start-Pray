// Public and member pages share the same palette. Admin screens use their own surface.
export function resolveSurface(pathname) {
  return /^\/admin(?:\/|$)/.test(pathname || "") ? "day" : "night";
}
