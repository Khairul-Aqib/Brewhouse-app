// Where a tree path ends up once `from` has been renamed or moved to `to`, or deleted (null). A path that is
// not affected comes back as it was; a deleted one comes back as null.
export function movedPath(path, from, to) {
  if (path !== from && !path.startsWith(`${from}/`)) return path;
  return to === null ? null : to + path.slice(from.length);
}

// Without the paths that are inside another one in the list, so a folder is not handled twice.
export const topmost = (paths) => paths.filter((path) => !paths.some((other) => other !== path && path.startsWith(`${other}/`)));
