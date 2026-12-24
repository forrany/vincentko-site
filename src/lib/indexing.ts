export function isTaxonomyPath(pathname: string): boolean {
  return /^\/(tags|categories)(\/|$)/.test(pathname);
}
