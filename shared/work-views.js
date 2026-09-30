import { PLATFORMS } from "./schema.js";

// 原数组顺序即优先级；不使用 App 分组、简称或开发状态过滤。
export function buildWorkView(workspace, owner = null) {
  const requirements = workspace?.requirements || [];
  const people = new Set();
  let developmentCount = 0;
  let processCount = 0;
  const items = [];
  requirements.forEach((requirement, index) => {
    const platforms = PLATFORMS.filter(({ key }) => {
      const owners = requirement.statuses?.development?.[key]?.owner || [];
      owners.forEach((name) => people.add(name));
      return owners.includes(owner);
    });
    const processOwner = requirement.iterationOwner;
    if (processOwner) people.add(processOwner);
    const process = Boolean(owner && processOwner === owner);
    if (owner !== null && !platforms.length && !process) return;
    const fullName = (requirement.name || "").replace(/\s+/g, " ").trim();
    const match = fullName.match(/^(XQ-\d{4}-\d{2}-\d{2}-\d{3})\s*(.*)$/);
    items.push({
      id: requirement.id,
      rank: index + 1,
      code: match?.[1] || "",
      name: match ? match[2] : fullName || "未命名需求",
      platforms: platforms.map(({ label }) => label),
      process,
    });
    developmentCount += platforms.length;
    processCount += Number(process);
  });
  return { workspaceName: workspace?.name || "未命名工作空间", owner, items,
    people: [...people], developmentCount, processCount };
}

export function buildTeamView(workspace, excludedPeople = []) {
  const overview = buildWorkView(workspace);
  return {
    workspaceName: overview.workspaceName,
    people: overview.people,
    members: overview.people.filter((owner) => !excludedPeople.includes(owner))
      .map((owner) => buildWorkView(workspace, owner)),
  };
}
