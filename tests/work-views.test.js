import test from "node:test";
import assert from "node:assert/strict";
import { buildWorkView } from "../shared/work-views.js";
import { normalizeRequirement } from "../shared/state.js";

const requirements = [
  normalizeRequirement({ id: "a", name: "XQ-2026-04-29-001\t完整需求【个人】", shortName: "不要显示简称", iterationOwner: "甲", statuses: {
    development: { ios: { value: "已完成", owner: ["甲", "乙"] }, harmony: { value: "无需", owner: ["甲"] } },
  } }),
  normalizeRequirement({ id: "b", name: "未分配需求", statuses: { testing: { ios: { owner: ["只做测试"] } } } }),
  normalizeRequirement({ id: "c", name: "XQ-2026-04-29-001\n完整需求【企业】", iterationOwner: "乙" }),
];

test("汇总保留完整名称、重复需求号及原优先级，不修改源数据", () => {
  const before = structuredClone(requirements);
  const result = buildWorkView({ name: "测试", requirements });
  assert.deepEqual(result.items.map(({ id, rank }) => [id, rank]), [["a", 1], ["b", 2], ["c", 3]]);
  assert.equal(result.items[0].code, "XQ-2026-04-29-001");
  assert.equal(result.items[0].name, "完整需求【个人】");
  assert.equal(result.items[2].code, result.items[0].code);
  assert.equal(result.items[1].name, "未分配需求");
  assert.deepEqual(requirements, before);
});

test("单人合并开发和流程，按平台计数，不按开发状态过滤，不混入测试", () => {
  const result = buildWorkView({ requirements }, "甲");
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0].platforms, ["iOS", "鸿蒙"]);
  assert.equal(result.items[0].process, true);
  assert.equal(result.developmentCount, 2);
  assert.equal(result.processCount, 1);
  assert.deepEqual(result.people, ["甲", "乙"]);
  const second = buildWorkView({ requirements }, "乙");
  assert.deepEqual(second.items.map(({ rank }) => rank), [1, 3]);
  assert.equal(second.items[1].process, true);
});

test("重排、空空间和切换到无该人员的空间", () => {
  assert.deepEqual(buildWorkView({ requirements: [...requirements].reverse() }, "乙").items.map(({ id, rank }) => [id, rank]), [["c", 1], ["a", 3]]);
  assert.deepEqual(buildWorkView({ requirements: [] }, "甲").items, []);
  assert.deepEqual(buildWorkView({ requirements }, "其他人").items, []);
  assert.deepEqual(buildWorkView(null).people, []);
});

test("多人汇总按实际人员分区，可排除人员，保持各人原优先级与计数", async () => {
  const { buildTeamView } = await import("../shared/work-views.js");
  const result = buildTeamView({ name: "多人", requirements });
  assert.deepEqual(result.members.map((m) => m.owner), ["甲", "乙"]);
  assert.deepEqual(result.members[1].items.map((item) => item.rank), [1, 3]);
  assert.equal(result.members[0].developmentCount, 2);
  assert.equal(result.members[0].processCount, 1);
  assert.deepEqual(buildTeamView({ requirements }, ["甲"]).members.map((m) => m.owner), ["乙"]);
  assert.deepEqual(buildTeamView({ requirements }, ["甲", "乙"]).members, []);
  assert.deepEqual(buildTeamView({ requirements: [] }).members, []);
});
