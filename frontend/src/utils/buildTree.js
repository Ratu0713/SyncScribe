// Turns the flat list from the server into nested folders (folders first, then files)
export function buildTree(nodes) {
  const byId = new Map(nodes.map((n) => [n._id, { ...n, children: [] }]));
  const roots = [];
  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId).children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sort = (list) => {
    list.sort((a, b) =>
      a.type === b.type
        ? a.name.localeCompare(b.name)
        : a.type === "folder" ? -1 : 1
    );
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}