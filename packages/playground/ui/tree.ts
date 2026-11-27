/** The groups as a tree: titles with levels in them make folders, and a folder is a scene. */

import type { Group } from "../shared/model.ts";
import { slug } from "../shared/text.ts";

/** A level of the tree: a folder of groups, a group, or both at once. */
export interface Branch {
  readonly label: string;
  /** Its address: the path of the collection page that shows everything below it. */
  readonly path: string;
  group?: Group;
  readonly children: Branch[];
}

export function treeOf(groups: readonly Group[]): Branch[] {
  const roots: Branch[] = [];
  for (const group of groups) {
    let level = roots;
    let path = "";
    group.path.forEach((label, index) => {
      const last = index === group.path.length - 1;
      path = last ? group.id : path === "" ? slug(label) : `${path}/${slug(label)}`;
      let branch = level.find((each) => each.path === path);
      if (!branch) level.push((branch = { label, path, children: [] }));
      if (last) branch.group = group;
      level = branch.children;
    });
  }
  return roots;
}

/** Every group at or below a branch. */
export function groupsOf(branch: Branch): Group[] {
  return [...(branch.group ? [branch.group] : []), ...branch.children.flatMap(groupsOf)];
}

/** How many sounds a branch holds. */
export function countOf(branch: Branch): number {
  return groupsOf(branch).reduce((sum, group) => sum + group.entries.length, 0);
}
