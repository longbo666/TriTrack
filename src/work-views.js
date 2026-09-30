import { CANVAS_FONT, wrapCanvasText, downloadCanvasPng } from "../shared/png-export.js";
import { buildWorkView } from "../shared/work-views.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function roleText(item) {
  return [item.platforms.length ? `开发：${item.platforms.join(" / ")}` : "",
    item.process ? "流程负责人" : ""].filter(Boolean).join("　｜　");
}

function summary(model) {
  return `开发 ${model.developmentCount} 项 ＋ 流程 ${model.processCount} 项 · 折算 ${model.developmentCount + model.processCount} 项`;
}

export function renderWorkView(container, workspace, mode, selectedOwner, onOwnerChange) {
  const overview = buildWorkView(workspace);
  const owner = overview.people.includes(selectedOwner) ? selectedOwner : overview.people[0];
  const model = mode === "person" ? buildWorkView(workspace, owner || "") : overview;
  const toolbar = element("div", "work-view-toolbar");
  if (mode === "person") {
    const label = element("label", "", "人员 ");
    const select = element("select");
    select.id = "personSelect";
    for (const name of overview.people) {
      const option = element("option", "", name);
      option.value = name;
      option.selected = name === owner;
      select.append(option);
    }
    select.disabled = !overview.people.length;
    select.addEventListener("change", () => onOwnerChange(select.value));
    label.append(select);
    toolbar.append(label);
  }
  const download = element("button", "ghost", "下载 PNG");
  download.disabled = !model.items.length;
  download.addEventListener("click", async () => {
    download.disabled = true;
    download.textContent = "生成中…";
    try {
      await downloadWorkView(model);
    } catch (error) {
      console.error("生成图片失败", error);
      alert(error.message || "图片生成失败，请重试");
    } finally {
      download.disabled = !model.items.length;
      download.textContent = "下载 PNG";
    }
  });
  toolbar.append(download);
  const sheet = element("section", "work-sheet");
  sheet.setAttribute("aria-label", mode === "person" ? "个人工作清单" : "需求优先级汇总");
  sheet.append(element("p", "work-eyebrow", model.workspaceName));
  sheet.append(element("h1", "", mode === "person" ? `${owner || "暂无人员"} · 工作清单` : "需求优先级总览"));
  if (mode === "person" && owner) sheet.append(element("p", "work-summary", summary(model)));
  sheet.append(element("p", "work-hint", "按需求表顺序排列 · 上方优先 · 序号为原表位置"));
  const list = element("ol", "work-list");
  for (const item of model.items) {
    const row = element("li", "work-item");
    row.value = item.rank;
    row.append(element("span", "work-rank", String(item.rank).padStart(2, "0")));
    const body = element("div", "work-item-body");
    if (item.code) body.append(element("div", "work-code", item.code));
    body.append(element("div", "work-name", item.name));
    if (mode === "person") body.append(element("div", "work-role", roleText(item)));
    row.append(body);
    list.append(row);
  }
  sheet.append(list);
  if (!model.items.length) sheet.append(element("p", "work-hint", mode === "person" ? "暂无已分配的开发或流程工作" : "暂无需求，请在跟进表中新增"));
  if (mode === "person" && owner) sheet.append(element("p", "work-hint", "仅列开发和流程，不区分开发状态；开发数量按平台计算，流程每项折算 1 项。"));
  container.replaceChildren(toolbar, sheet);
  return owner;
}

// 与页面共用数据模型，直接用 Canvas 输出清晰 PNG，无网络或截图依赖。
async function downloadWorkView(model) {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持图片生成");
  const width = 1440;
  const font = CANVAS_FONT;
  const setFont = (size) => { ctx.font = `${size}px ${font}`; };
  const wrap = (text, size, width) => wrapCanvasText(ctx, text, size, width);
  const title = model.owner === null ? "需求优先级总览" : `${model.owner} · 工作清单`;
  const headingLines = wrap(title, 54, 1320);
  const workspaceLines = wrap(model.workspaceName, 30, 1320);
  let height = 80 + workspaceLines.length * 42 + headingLines.length * 70 + (model.owner === null ? 70 : 130);
  const rows = model.items.map((item) => {
    const nameLines = wrap(item.name, 36, 1140);
    const roles = model.owner === null ? [] : wrap(roleText(item), 28, 1140);
    const rowHeight = 48 + (item.code ? 48 : 0) + nameLines.length * 50 + roles.length * 42;
    height += rowHeight + 22;
    return { item, nameLines, roles, rowHeight };
  });
  height += 50;
  if (height > 28000) throw new Error("需求过多，图片过长；请按人员下载或使用浏览器打印保存。");
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = "#eef3f8";
  ctx.fillRect(0, 0, width, height);
  const text = (value, x, y, size, color = "#193149") => {
    setFont(size);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };
  let y = 60;
  workspaceLines.forEach((line) => { text(line, 60, y, 30, "#586d82"); y += 42; });
  headingLines.forEach((line) => { text(line, 60, y + 20, 54); y += 70; });
  if (model.owner !== null) { text(summary(model), 60, y + 14, 32, "#2165aa"); y += 60; }
  text("按需求表顺序排列 · 上方优先 · 序号为原表位置", 60, y + 12, 28, "#586d82");
  y += 60;
  for (const { item, nameLines, roles, rowHeight } of rows) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(60, y, 1320, rowHeight, 20);
    ctx.fill();
    text(String(item.rank).padStart(2, "0"), 84, y + 52, 32, "#637a91");
    let lineY = y + 52;
    if (item.code) { text(item.code, 180, lineY, 32, "#2165aa"); lineY += 48; }
    nameLines.forEach((line) => { text(line, 180, lineY, 36); lineY += 50; });
    roles.forEach((line) => { text(line, 180, lineY, 28, "#586d82"); lineY += 42; });
    y += rowHeight + 22;
  }
  await downloadCanvasPng(canvas, `${model.workspaceName}-${model.owner || "需求优先级"}.png`);
}
