import { CANVAS_FONT, wrapCanvasText, downloadCanvasPng } from "../shared/png-export.js";
import { buildTeamView } from "../shared/work-views.js";

function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

const total = (member) => member.developmentCount + member.processCount;
const groups = (member) => [
  { title: "开发", items: member.items.filter((item) => item.platforms.length), development: true },
  { title: "流程", items: member.items.filter((item) => item.process), development: false },
];

export function renderTeamView(container, workspace, excludedPeople, onExcludeChange) {
  const model = buildTeamView(workspace, excludedPeople);
  const toolbar = node("div", "work-view-toolbar");
  const people = node("fieldset", "team-people");
  people.append(node("legend", "", "显示人员"));
  for (const owner of model.people) {
    const label = node("label", "");
    const input = node("input", "");
    input.type = "checkbox";
    input.checked = !excludedPeople.includes(owner);
    input.addEventListener("change", () => {
      onExcludeChange(input.checked ? excludedPeople.filter((name) => name !== owner) : [...excludedPeople, owner]);
    });
    label.append(input, document.createTextNode(owner));
    people.append(label);
  }
  toolbar.append(people);
  const download = node("button", "ghost", "下载 PNG");
  download.disabled = !model.members.length;
  download.addEventListener("click", async () => {
    download.disabled = true;
    download.textContent = "生成中…";
    try { await downloadTeamView(model); }
    catch (error) { console.error(error); alert(error.message || "图片生成失败，请重试"); }
    finally { download.disabled = !model.members.length; download.textContent = "下载 PNG"; }
  });
  toolbar.append(download);
  const sheet = node("section", "work-sheet team-sheet");
  sheet.setAttribute("aria-label", "多人分工汇总");
  sheet.append(node("p", "work-eyebrow", model.workspaceName), node("h1", "", "人员工作分配"));
  sheet.append(node("p", "work-summary", model.members.map((m) => `${m.owner} ${total(m)} 项`).join("　·　")));
  sheet.append(node("p", "work-hint", "完整需求号与名称 · 开发与流程分列 · 各栏按原表优先级排列"));
  const grid = node("div", "team-grid");
  for (const member of model.members) {
    const card = node("article", "team-member");
    const heading = node("header", "team-heading");
    heading.append(node("h2", "", member.owner), node("span", "work-code", `折算 ${total(member)} 项`));
    card.append(heading, node("p", "work-hint", `开发 ${member.developmentCount} 项 ＋ 流程 ${member.processCount} 项`));
    const sections = node("div", "team-sections");
    for (const group of groups(member)) {
      if (!group.items.length) continue;
      const section = node("section", group.development ? "team-development" : "team-process");
      section.append(node("h3", "", group.title));
      for (const item of group.items) {
        const row = node("div", "team-task");
        const meta = node("div", "team-task-meta");
        if (item.code) meta.append(node("span", "work-code", item.code));
        if (group.development) meta.append(node("span", "team-platforms", item.platforms.join(" / ")));
        row.append(meta, node("div", "work-name", item.name));
        section.append(row);
      }
      sections.append(section);
    }
    card.append(sections);
    grid.append(card);
  }
  sheet.append(grid);
  if (!model.members.length) sheet.append(node("p", "work-hint", model.people.length ? "请选择要显示的人员" : "暂无已分配的开发或流程工作"));
  sheet.append(node("p", "work-hint", "不区分开发状态。开发按平台计数，流程每项折算 1 项；折算数量不等于实际人天。"));
  container.replaceChildren(toolbar, sheet);
}

async function downloadTeamView(model) {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持图片生成");
  const font = CANVAS_FONT;
  const wrap = (text, size, width) => wrapCanvasText(ctx, text, size, width);
  const width = 2460, cardWidth = 1155, gap = 30, margin = 60;
  const workspaceLines = wrap(model.workspaceName, 36, width - 120);
  const summaryLines = wrap(model.members.map((m) => `${m.owner} ${total(m)} 项`).join("　·　"), 30, width - 120);
  const top = 180 + workspaceLines.length * 50 + summaryLines.length * 44;
  const cards = model.members.map((member, index) => {
    const ownerLines = wrap(member.owner, 44, cardWidth - 80);
    const sections = groups(member).filter((group) => group.items.length).map((group) => {
      const rows = group.items.map((item) => ({
        code: item.code, platforms: group.development ? item.platforms.join(" / ") : "",
        lines: wrap(item.name, 30, cardWidth - 80),
      }));
      return { ...group, rows, height: 60 + rows.reduce((sum, row) => sum + 42 + row.lines.length * 44 + 24, 0) };
    });
    const wide = index === model.members.length - 1 && index % 2 === 0;
    const sectionsHeight = wide ? Math.max(0, ...sections.map((s) => s.height)) : sections.reduce((sum, s) => sum + s.height, 0);
    return { member, ownerLines, sections, height: 150 + ownerLines.length * 56 + sectionsHeight };
  });
  const rowHeights = [];
  for (let i = 0; i < cards.length; i += 2) rowHeights.push(Math.max(cards[i].height, cards[i + 1]?.height || 0));
  const height = top + rowHeights.reduce((sum, h) => sum + h + gap, 0) + 110;
  if (height > 16000) throw new Error("汇总图片过长，请减少显示人员或使用单人清单下载。");
  canvas.width = width; canvas.height = height;
  ctx.fillStyle = "#eef3f8"; ctx.fillRect(0, 0, width, height);
  const text = (value, x, y, size, color = "#193149") => {
    ctx.font = `${size}px ${font}`; ctx.fillStyle = color; ctx.fillText(value, x, y);
  };
  let y = 65;
  workspaceLines.forEach((line) => { text(line, margin, y, 36, "#586d82"); y += 50; });
  text("人员工作分配", margin, y + 15, 54); y += 85;
  summaryLines.forEach((line) => { text(line, margin, y, 30, "#2165aa"); y += 44; });
  text("完整需求号与名称 · 各栏按原表优先级排列", margin, y + 6, 28, "#586d82");
  let rowY = top;
  cards.forEach((card, index) => {
    const x = margin + (index % 2) * (cardWidth + gap);
    const wide = index === cards.length - 1 && index % 2 === 0;
    ctx.fillStyle = "#ffffff"; ctx.beginPath();
    ctx.roundRect(x, rowY, wide ? width - 120 : cardWidth, rowHeights[Math.floor(index / 2)], 22); ctx.fill();
    ctx.fillStyle = "#2165aa"; ctx.fillRect(x + 20, rowY, (wide ? width - 120 : cardWidth) - 40, 6);
    let yy = rowY + 65;
    card.ownerLines.forEach((line) => { text(line, x + 40, yy, 44); yy += 56; });
    text(`开发 ${card.member.developmentCount} 项 ＋ 流程 ${card.member.processCount} 项 · 折算 ${total(card.member)} 项`, x + 40, yy, 28, "#586d82");
    yy += 65;
    const sectionTop = yy;
    card.sections.forEach((section, sectionIndex) => {
      const sx = wide ? x + sectionIndex * (cardWidth + gap) : x;
      if (wide) yy = sectionTop;
      text(section.title, sx + 40, yy, 32, section.development ? "#2165aa" : "#9b5814"); yy += 52;
      for (const row of section.rows) {
        text(row.code, sx + 40, yy, 28, "#2165aa");
        ctx.font = `26px ${font}`;
        text(row.platforms, sx + cardWidth - 40 - ctx.measureText(row.platforms).width, yy, 26, "#586d82"); yy += 42;
        row.lines.forEach((line) => { text(line, sx + 40, yy, 30); yy += 44; });
        yy += 24;
      }
      yy += 8;
    });
    if (index % 2 === 1 || wide) rowY += rowHeights[Math.floor(index / 2)] + gap;
  });
  text("开发按平台计数，流程每项折算 1 项；不区分开发状态，折算数量不等于实际人天。", margin, height - 45, 28, "#586d82");
  await downloadCanvasPng(canvas, `${model.workspaceName}-多人分工汇总.png`);
}
