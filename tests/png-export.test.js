import test from "node:test";
import assert from "node:assert/strict";
import { wrapCanvasText, CANVAS_FONT } from "../shared/png-export.js";

test("Canvas 换行保留全部字符，空文案及超宽单字符不产生空行", () => {
  const context = { font: "", measureText: (value) => ({ width: [...value].length * 10 }) };
  assert.deepEqual(wrapCanvasText(context, "需求🙂完整名称", 30, 30), ["需求🙂", "完整名", "称"]);
  assert.equal(context.font, `30px ${CANVAS_FONT}`);
  assert.deepEqual(wrapCanvasText(context, "", 20, 10), []);
  assert.deepEqual(wrapCanvasText(context, "中文", 20, 5), ["中", "文"]);
});
