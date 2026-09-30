import test from "node:test";
import assert from "node:assert/strict";
import { APP_OPTIONS } from "../shared/schema.js";
import {
  normalizeRequirement,
  normalizeState,
  groupRequirementsByApp,
  reorderRequirements,
  exportWorkspacePayload,
  parseWorkspacePayload,
} from "../shared/state.js";

test("旧需求补齐 App 和简称，保留原名称及人员", () => {
  const item = normalizeRequirement({
    id: "old", name: "原始完整名称",
    statuses: { development: { android: { value: "开发中", owner: "龙波" } } },
  });
  assert.equal(item.app, "");
  assert.equal(item.shortName, "");
  assert.equal(item.iterationOwner, "");
  assert.equal(item.name, "原始完整名称");
  assert.deepEqual(item.statuses.development.android.owner, ["龙波"]);
});

test("App 仅接受枚举值，非法值归未分类", () => {
  for (const app of APP_OPTIONS) assert.equal(normalizeRequirement({ app }).app, app);
  assert.equal(normalizeRequirement({ app: "不存在的 App", shortName: 123 }).app, "");
  assert.equal(normalizeRequirement({ shortName: 123 }).shortName, "");
});

test("分组按枚举排列，保留组内顺序且不改动原顺序", () => {
  const requirements = [
    { id: "a", app: APP_OPTIONS[1] },
    { id: "b", app: APP_OPTIONS[0] },
    { id: "c", app: "" },
    { id: "d", app: APP_OPTIONS[1] },
  ];
  const groups = groupRequirementsByApp(requirements);
  assert.deepEqual(groups.map((group) => group.app), [APP_OPTIONS[0], APP_OPTIONS[1], ""]);
  assert.deepEqual(groups[1].requirements.map((item) => item.id), ["a", "d"]);
  assert.deepEqual(requirements.map((item) => item.id), ["a", "b", "c", "d"]);
});

test("组内重排保留其他 App 的位置和全部字段", () => {
  const requirements = [
    { id: "a", app: APP_OPTIONS[0], shortName: "简称 A" },
    { id: "b", app: APP_OPTIONS[1] },
    { id: "c", app: APP_OPTIONS[0] },
    { id: "d", app: "" },
  ];
  const result = reorderRequirements(requirements, ["c", "a"]);
  assert.deepEqual(result.map((item) => item.id), ["c", "b", "a", "d"]);
  assert.equal(result[2].shortName, "简称 A");
  assert.equal(result[2].app, APP_OPTIONS[0]);
  assert.deepEqual(requirements.map((item) => item.id), ["a", "b", "c", "d"]);
  assert.deepEqual(reorderRequirements(requirements, ["d", "c", "b", "a"]).map((item) => item.id), ["d", "c", "b", "a"]);
  assert.throws(() => reorderRequirements(requirements, ["a", "a"]));
  assert.throws(() => reorderRequirements(requirements, ["missing"]));
});

test("规范化与导入导出保留 App、简称、多选人员及需求顺序", () => {
  const state = normalizeState({ activeWorkspaceId: "w", workspaces: [{
    id: "w", name: "测试空间", requirements: [{
      id: "a", name: "完整名称", shortName: "简称", app: APP_OPTIONS[6], iterationOwner: "陈成",
      statuses: { development: { ios: { owner: ["龙波", "陈成"] } } },
    }, { id: "b", name: "没有简称" }],
  }] });
  assert.deepEqual(normalizeState(state), state);
  const parsed = parseWorkspacePayload(JSON.stringify(exportWorkspacePayload(state.workspaces[0])));
  assert.deepEqual(parsed.workspace.requirements, state.workspaces[0].requirements);
  assert.deepEqual(parseWorkspacePayload(JSON.stringify(state)).state, state);
});

test("迭代负责人规范化及排序不丢失", () => {
  assert.equal(normalizeRequirement({ iterationOwner: null }).iterationOwner, "");
  assert.equal(normalizeRequirement({ iterationOwner: ["龙波"] }).iterationOwner, "");
  const requirements = [
    normalizeRequirement({ id: "a", iterationOwner: " 龙波 " }),
    normalizeRequirement({ id: "b", iterationOwner: "陈成" }),
  ];
  assert.equal(requirements[0].iterationOwner, "龙波");
  assert.deepEqual(reorderRequirements(requirements, ["b", "a"])
    .map((item) => item.iterationOwner), ["陈成", "龙波"]);
});
