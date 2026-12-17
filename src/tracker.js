import { PHASES, PLATFORMS, STATUS_COLORS, OWNER_OPTIONS } from "./constants.js";
import { APP_OPTIONS } from "../shared/schema.js";
import { groupRequirementsByApp, reorderRequirements, transferRequirement } from "../shared/state.js";
import { renderWorkView } from "./work-views.js";
import { renderTeamView } from "./team-view.js";
import {
  createEmptyRequirement,
  createSampleRequirements,
  createWorkspace,
  loadState,
  saveState,
  exportWorkspace,
  importWorkspacePayload,
} from "./storage.js";

export class RequirementTracker {
  constructor(container) {
    this.container = container;
    this.state = null;
    this.workView = "table";
    this.workViewOwner = null;
    this.excludedTeamPeople = [];
    this.columnHeaders = new Map();
    this.highlightedRows = [];
    this.highlightedHeaders = [];
    this.indicator = document.getElementById("cellIndicator");
    this.nameHeights = new Map();
    this.viewSettings = { groupByApp: false, showShortNames: false };
    try {
      const saved = JSON.parse(localStorage.getItem("tritrack-view-settings"));
      this.viewSettings = {
        groupByApp: saved?.groupByApp === true,
        showShortNames: saved?.showShortNames === true,
      };
    } catch (error) {
      console.warn("读取显示偏好失败", error);
    }
    this.nameObserver = new ResizeObserver((entries) => {
      entries.forEach(({ target, contentRect }) => {
        if (target.dataset.width && target.clientHeight !== Number(target.dataset.autoHeight)) {
          this.nameHeights.set(target.dataset.requirementId, target.clientHeight);
        }
        if (target.dataset.width !== String(contentRect.width)) {
          target.dataset.width = String(contentRect.width);
          this.resizeName(target);
        }
      });
    });
    document.addEventListener("click", (event) => {
      this.container.querySelectorAll(".owner-picker[open]").forEach((picker) => {
        if (!picker.contains(event.target)) picker.open = false;
      });
    });
    this.container.addEventListener("mouseover", (event) =>
      this.handleCellHover(event)
    );
    this.container.addEventListener("mouseleave", () =>
      this.clearHighlight()
    );
  }

  async init() {
    this.state = await loadState();
    const changed = this.ensureWorkspaceAvailability();
    if (changed) {
      await this.persist();
    }
    this.render();
  }

  ensureWorkspaceAvailability() {
    let changed = false;
    if (!Array.isArray(this.state.workspaces) || this.state.workspaces.length === 0) {
      const fallback = createWorkspace("默认工作空间", []);
      this.state = {
        activeWorkspaceId: fallback.id,
        workspaces: [fallback],
      };
      changed = true;
    }
    if (
      !this.state.activeWorkspaceId ||
      !this.state.workspaces.some((ws) => ws.id === this.state.activeWorkspaceId)
    ) {
      this.state.activeWorkspaceId = this.state.workspaces[0].id;
      changed = true;
    }
    return changed;
  }

  getActiveWorkspace() {
    this.ensureWorkspaceAvailability();
    return this.state.workspaces.find((ws) => ws.id === this.state.activeWorkspaceId);
  }

  async persist() {
    try {
      await saveState(this.state);
    } catch (error) {
      console.error("保存失败", error);
      alert("保存失败，请稍后重试");
    }
  }

  render() {
    if (!this.state) return;
    this.renderWorkspaceHeader();
    document.getElementById("groupByApp").value = this.viewSettings.groupByApp ? "app" : "none";
    document.getElementById("nameDisplay").value = this.viewSettings.showShortNames ? "short" : "full";
    this.renderTable();
  }

  setViewSettings(settings) {
    Object.assign(this.viewSettings, settings);
    try {
      localStorage.setItem("tritrack-view-settings", JSON.stringify(this.viewSettings));
    } catch (error) {
      console.warn("保存显示偏好失败", error);
    }
    this.render();
  }

  getRequirementName(item) {
    return this.viewSettings.showShortNames && item.shortName.trim()
      ? item.shortName
      : item.name;
  }

  editNames(item) {
    this.editingRequirementId = item.id;
    document.getElementById("requirementFullName").value = item.name;
    document.getElementById("requirementShortName").value = item.shortName;
    document.getElementById("nameEditor").showModal();
  }

  saveNames() {
    const item = this.getActiveWorkspace().requirements.find((requirement) =>
      requirement.id === this.editingRequirementId
    );
    if (!item) return;
    item.name = document.getElementById("requirementFullName").value;
    item.shortName = document.getElementById("requirementShortName").value;
    this.persist();
    document.getElementById("nameEditor").close();
    this.renderTable();
  }

  renderWorkspaceHeader() {
    const select = document.getElementById("workspaceSelect");
    const folder = document.getElementById("workspaceFolder");
    const current = this.getActiveWorkspace();
    for (const option of folder.options) {
      option.disabled = !this.state.workspaces.some((ws) => ws.archived === (option.value === "archive"));
    }
    folder.value = current.archived ? "archive" : "active";
    const tables = this.state.workspaces.filter((ws) => ws.archived === current.archived);
    select.replaceChildren(...tables.map((ws) => new Option(ws.name, ws.id)));
    select.value = current.id;
    document.getElementById("archiveWorkspace").textContent = current.archived ? "移回使用中" : "移入归档";
  }

  setWorkView(mode) {
    if (!["table", "priority", "person", "team"].includes(mode)) return;
    this.workView = mode;
    this.renderTable();
  }

  renderTable() {
    this.clearHighlight();
    this.nameObserver.disconnect();
    const workspace = this.getActiveWorkspace();
    const requirements = workspace?.requirements || [];

    const isTable = this.workView === "table";
    this.container.classList.toggle("work-view-container", !isTable);
    for (const id of ["groupByApp", "nameDisplay"]) {
      const control = document.getElementById(id);
      if (control) control.closest("label").hidden = !isTable;
    }
    const footer = document.querySelector(".table-footer");
    if (footer) footer.hidden = !isTable;
    if (this.workView === "team") {
      renderTeamView(this.container, workspace, this.excludedTeamPeople, (excluded) => {
        this.excludedTeamPeople = excluded;
        this.renderTable();
      });
      return;
    }
    if (!isTable) {
      this.workViewOwner = renderWorkView(this.container, workspace, this.workView,
        this.workViewOwner, (owner) => {
          this.workViewOwner = owner;
          this.renderTable();
          document.getElementById("personSelect")?.focus();
        });
      return;
    }

    this.container.innerHTML = "";
    const tableFragment = document
      .getElementById("tableTemplate")
      .content.cloneNode(true);

    const phaseRow = tableFragment.querySelector("#phaseRow");
    const platformRow = tableFragment.querySelector("#platformRow");
    const body = tableFragment.querySelector("#tableBody");
    this.columnHeaders = new Map();
    const nameHeader = phaseRow.querySelector("th");
    if (nameHeader) {
      nameHeader.textContent = this.viewSettings.showShortNames ? "需求简称" : "需求名称";
      nameHeader.dataset.colKey = "name";
      this.columnHeaders.set("name", nameHeader);
    }

    PHASES.forEach((phase) => {
      if (phase.key === "testing") {
        const ownerHeader = document.createElement("th");
        ownerHeader.textContent = "迭代负责人";
        ownerHeader.rowSpan = 2;
        ownerHeader.dataset.colKey = "iterationOwner";
        this.columnHeaders.set("iterationOwner", ownerHeader);
        phaseRow.appendChild(ownerHeader);
      }
      const phaseTh = document.createElement("th");
      phaseTh.textContent = phase.label;
      phaseTh.colSpan = PLATFORMS.length;
      phaseRow.appendChild(phaseTh);

      for (const platform of PLATFORMS) {
        const platformTh = document.createElement("th");
        platformTh.textContent = platform.label;
        const colKey = `${phase.key}-${platform.key}`;
        platformTh.dataset.colKey = colKey;
        this.columnHeaders.set(colKey, platformTh);
        platformRow.appendChild(platformTh);
      }
    });


    if (requirements.length === 0) {
      const emptyRow = document.createElement("tr");
      const emptyCell = document.createElement("td");
      emptyCell.colSpan = PLATFORMS.length * PHASES.length + 2;
      emptyCell.className = "empty-tip";
      emptyCell.textContent = "暂无需求，点击上方“新增需求”开始";
      emptyRow.appendChild(emptyCell);
      body.appendChild(emptyRow);
    } else if (this.viewSettings.groupByApp) {
      const table = tableFragment.querySelector("table");
      body.remove();
      groupRequirementsByApp(requirements).forEach((group) => {
        const groupBody = document.createElement("tbody");
        groupBody.className = "requirement-group";
        groupBody.dataset.app = group.app;
        const headingRow = document.createElement("tr");
        const heading = document.createElement("th");
        heading.colSpan = PLATFORMS.length * PHASES.length + 2;
        heading.scope = "rowgroup";
        heading.className = "app-group-title";
        heading.textContent = `${group.app || "未分类"} · ${group.requirements.length} 项`;
        headingRow.appendChild(heading);
        groupBody.appendChild(headingRow);
        group.requirements.forEach((item) => {
          groupBody.appendChild(this.renderRow(item, requirements.indexOf(item)));
        });
        table.appendChild(groupBody);
      });
    } else {
      requirements.forEach((item, index) =>
        body.appendChild(this.renderRow(item, index))
      );
    }

    this.container.appendChild(tableFragment);
    this.container.querySelectorAll(".name-cell textarea").forEach((textarea) => {
      this.resizeName(textarea);
      this.nameObserver.observe(textarea);
    });
  }

  resizeName(textarea) {
    const manualHeight = this.nameHeights.get(textarea.dataset.requirementId);
    if (manualHeight) {
      textarea.style.height = `${manualHeight}px`;
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
    textarea.dataset.autoHeight = String(textarea.clientHeight);
  }

  moveRequirement(sourceId, targetId, after = false) {
    const workspace = this.getActiveWorkspace();
    const source = workspace.requirements.find((item) => item.id === sourceId);
    const requirements = workspace.requirements.filter((item) =>
      !this.viewSettings.groupByApp || item.app === source?.app
    );
    const from = requirements.findIndex((item) => item.id === sourceId);
    if (from < 0 || sourceId === targetId) return;
    if (!requirements.some((item) => item.id === targetId)) return;
    const [item] = requirements.splice(from, 1);
    const to = requirements.findIndex((row) => row.id === targetId);
    requirements.splice(to + (after ? 1 : 0), 0, item);
    workspace.requirements = reorderRequirements(workspace.requirements, requirements.map((row) => row.id));
    this.persist();
    this.renderTable();
    const movedRow = Array.from(this.container.querySelectorAll(".requirement-row"))
      .find((row) => row.dataset.requirementId === sourceId);
    movedRow?.querySelector(".row-drag")?.focus({ preventScroll: true });
  }

  startRowDrag(event, row) {
    if (event.button !== 0 || this.rowDrag) return;
    event.preventDefault();
    this.clearHighlight();
    this.container.querySelectorAll(".owner-picker[open]").forEach((picker) => {
      picker.open = false;
    });
    const body = row.parentElement;
    const originalRows = Array.from(body.children).filter((item) => item.classList.contains("requirement-row"));
    const rect = row.getBoundingClientRect();
    const preview = document.createElement("div");
    preview.className = "row-drag-preview";
    preview.setAttribute("aria-hidden", "true");
    preview.inert = true;
    preview.style.width = `${rect.width}px`;
    preview.style.left = `${rect.left}px`;
    preview.style.top = `${rect.top}px`;
    const table = document.createElement("table");
    const previewBody = document.createElement("tbody");
    const clone = row.cloneNode(true);
    clone.classList.remove("row-highlight");
    Array.from(row.cells).forEach((cell, index) => {
      const width = `${cell.getBoundingClientRect().width}px`;
      clone.cells[index].style.width = width;
      clone.cells[index].style.minWidth = width;
    });
    const controls = row.querySelectorAll("textarea, select, input");
    clone.querySelectorAll("textarea, select, input").forEach((control, index) => {
      control.value = controls[index].value;
      if (control.type === "checkbox") control.checked = controls[index].checked;
    });
    previewBody.appendChild(clone);
    table.appendChild(previewBody);
    preview.appendChild(table);
    document.body.appendChild(preview);
    row.classList.add("drag-placeholder");
    document.body.classList.add("sorting-rows");
    this.rowDrag = { row, preview };
    const offsetY = event.clientY - rect.top;
    let pointerY = event.clientY;
    let frame;

    const update = () => {
      let top = pointerY - offsetY;
      let groupTop;
      let groupBottom;
      if (this.viewSettings.groupByApp) {
        const groupRect = body.getBoundingClientRect();
        const headingHeight = body.querySelector(".app-group-title").offsetHeight;
        groupTop = groupRect.top + headingHeight;
        groupBottom = groupRect.bottom - rect.height;
        top = Math.max(groupTop, Math.min(top, groupBottom));
      }
      preview.style.top = `${top}px`;
      const center = top + rect.height / 2;
      const siblings = Array.from(body.children).filter((sibling) =>
        sibling !== row && sibling.classList.contains("requirement-row")
      );
      // offsetTop 不受让位动画的 transform 影响，避免在边界来回换位。
      const bodyTop = row.offsetParent.getBoundingClientRect().top;
      let next = siblings.find((sibling) =>
        center < bodyTop + sibling.offsetTop + sibling.offsetHeight / 2
      ) || null;
      if (this.viewSettings.groupByApp) {
        if (top <= groupTop + 1) next = siblings[0] || null;
        else if (top >= groupBottom - 1) next = null;
      }
      if (row.nextElementSibling === next) return;
      const oldTops = new Map(siblings.map((sibling) => [sibling, sibling.offsetTop]));
      body.insertBefore(row, next);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        siblings.forEach((sibling) => {
          const delta = oldTops.get(sibling) - sibling.offsetTop;
          if (!delta) return;
          sibling.getAnimations().forEach((animation) => animation.cancel());
          sibling.animate([
            { transform: `translateY(${delta}px)` },
            { transform: "translateY(0)" },
          ], { duration: 160, easing: "ease-out" });
        });
      }
    };
    const move = (moveEvent) => {
      if (moveEvent.pointerId !== event.pointerId) return;
      pointerY = moveEvent.clientY;
      update();
    };
    const scroll = () => {
      const edge = 60;
      const speed = pointerY < edge ? -12 : pointerY > window.innerHeight - edge ? 12 : 0;
      if (speed) {
        window.scrollBy(0, speed);
        update();
      }
      frame = requestAnimationFrame(scroll);
    };
    const finish = (cancelled) => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", keydown);
      if (this.container.hasPointerCapture(event.pointerId)) {
        this.container.releasePointerCapture(event.pointerId);
      }
      preview.remove();
      row.classList.remove("drag-placeholder");
      document.body.classList.remove("sorting-rows");
      this.rowDrag = null;
      const orderedRows = cancelled ? originalRows : Array.from(body.children)
        .filter((item) => item.classList.contains("requirement-row"));
      const changed = orderedRows.some((item, index) => item !== originalRows[index]);
      if (cancelled) body.append(...originalRows);
      if (changed) {
        const workspace = this.getActiveWorkspace();
        workspace.requirements = reorderRequirements(workspace.requirements,
          orderedRows.map((item) => item.dataset.requirementId));
        this.persist();
      }
      this.renderTable();
    };
    const up = (upEvent) => {
      if (upEvent.pointerId === event.pointerId) finish(false);
    };
    const cancel = () => finish(true);
    const keydown = (keyEvent) => {
      if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        cancel();
      }
    };
    this.container.setPointerCapture(event.pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", keydown);
    frame = requestAnimationFrame(scroll);
  }

  renderRow(item, rowIndex) {
    const tr = document.createElement("tr");
    tr.className = "requirement-row";
    tr.dataset.rowId = String(rowIndex);
    tr.dataset.requirementId = item.id;

    const rowLabel = this.getRequirementName(item)?.trim()
      ? this.getRequirementName(item).trim()
      : `第${rowIndex + 1}条需求`;

    const nameTd = document.createElement("td");
    nameTd.className = "name-cell";
    nameTd.dataset.rowId = String(rowIndex);
    nameTd.dataset.rowLabel = rowLabel;
    nameTd.dataset.colKey = "name";
    nameTd.dataset.colLabel = this.viewSettings.showShortNames ? "需求简称" : "需求名称";
    const dragHandle = document.createElement("button");
    dragHandle.type = "button";
    dragHandle.className = "row-drag";
    dragHandle.textContent = "⠿";
    dragHandle.title = "拖动排序，也可聚焦后按上下方向键移动";
    dragHandle.setAttribute("aria-label", `移动需求：${rowLabel}`);
    dragHandle.addEventListener("pointerdown", (event) => this.startRowDrag(event, tr));
    dragHandle.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const after = event.key === "ArrowDown";
      const requirements = this.getActiveWorkspace().requirements.filter((requirement) =>
        !this.viewSettings.groupByApp || requirement.app === item.app
      );
      const index = requirements.findIndex((requirement) => requirement.id === item.id);
      const target = requirements[index + (after ? 1 : -1)];
      if (target) this.moveRequirement(item.id, target.id, after);
    });
    nameTd.appendChild(dragHandle);
    const textarea = document.createElement("textarea");
    textarea.dataset.requirementId = item.id;
    textarea.rows = 2;
    textarea.setAttribute("aria-label", this.viewSettings.showShortNames ? "需求简称" : "需求名称");
    textarea.placeholder = this.viewSettings.showShortNames ? "请输入简称" : "请输入需求名称，可换行";
    textarea.title = this.viewSettings.showShortNames ? "编辑简称；留空显示完整名称" : "编辑完整需求名称";
    textarea.value = this.getRequirementName(item);
    textarea.addEventListener("input", (event) => {
      if (this.viewSettings.showShortNames) item.shortName = event.target.value;
      else item.name = event.target.value;
      this.resizeName(textarea);
      tr.querySelectorAll("td").forEach((cell) => {
        cell.dataset.rowLabel = this.getRequirementName(item).trim() || `第${rowIndex + 1}条需求`;
      });
      this.persist();
    });
    textarea.addEventListener("blur", () => {
      textarea.value = this.getRequirementName(item);
      this.resizeName(textarea);
    });
    nameTd.appendChild(textarea);

    const metadata = document.createElement("div");
    metadata.className = "requirement-meta";
    const appSelect = document.createElement("select");
    appSelect.className = "app-select";
    appSelect.setAttribute("aria-label", "所属 App");
    ["", ...APP_OPTIONS].forEach((app) => {
      const option = document.createElement("option");
      option.value = app;
      option.textContent = app || "未分类";
      option.selected = item.app === app;
      appSelect.appendChild(option);
    });
    appSelect.addEventListener("change", () => {
      item.app = appSelect.value;
      this.persist();
      this.renderTable();
    });
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "edit-names ghost";
    editButton.textContent = "✎";
    editButton.title = "编辑名称与简称";
    editButton.setAttribute("aria-label", "编辑名称与简称");
    editButton.addEventListener("click", () => this.editNames(item));
    metadata.append(appSelect, editButton);
    if (this.state.workspaces.length > 1) {
      const moveButton = document.createElement("button");
      moveButton.type = "button";
      moveButton.className = "ghost";
      moveButton.textContent = "移动到…";
      moveButton.addEventListener("click", () => this.openMoveDialog(item, rowIndex));
      metadata.appendChild(moveButton);
    }
    nameTd.appendChild(metadata);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "row-delete";
    deleteBtn.setAttribute("aria-label", "删除需求");
    deleteBtn.innerHTML = "&minus;";
    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.deleteRequirement(item.id);
    });
    nameTd.appendChild(deleteBtn);
    tr.appendChild(nameTd);

    for (const phase of PHASES) {
      if (phase.key === "testing") {
        const ownerCell = document.createElement("td");
        ownerCell.className = "iteration-owner-cell";
        ownerCell.dataset.rowId = String(rowIndex);
        ownerCell.dataset.rowLabel = rowLabel;
        ownerCell.dataset.colKey = "iterationOwner";
        ownerCell.dataset.colLabel = "迭代负责人";
        const ownerSelect = document.createElement("select");
        ownerSelect.setAttribute("aria-label", "迭代负责人");
        [...new Set([...OWNER_OPTIONS, item.iterationOwner])].forEach((owner) => {
          const option = document.createElement("option");
          option.value = owner;
          option.textContent = owner;
          option.selected = item.iterationOwner === owner;
          ownerSelect.appendChild(option);
        });
        ownerSelect.addEventListener("change", () => {
          item.iterationOwner = ownerSelect.value;
          this.persist();
        });
        ownerCell.appendChild(ownerSelect);
        tr.appendChild(ownerCell);
      }
      for (const platform of PLATFORMS) {
        const td = document.createElement("td");
        td.className = "status-cell";
        td.dataset.rowId = String(rowIndex);
        td.dataset.rowLabel = rowLabel;
        const colKey = `${phase.key}-${platform.key}`;
        td.dataset.colKey = colKey;
        td.dataset.colLabel = `${platform.label} · ${phase.label}`;
        const statusWrapper = document.createElement("div");
        statusWrapper.className = "status-wrapper";
        const statusData = item.statuses[phase.key][platform.key];

        const statusSelect = document.createElement("select");
        statusSelect.dataset.rowId = String(rowIndex);
        statusSelect.dataset.colKey = colKey;
        phase.options.forEach((option) => {
          const opt = document.createElement("option");
          opt.value = option;
          opt.textContent = option;
          if (statusData.value === option) {
            opt.selected = true;
          }
          statusSelect.appendChild(opt);
        });
        statusSelect.addEventListener("change", (event) => {
          const { value } = event.target;
          statusData.value = value;
          this.paintCell(td, phase.key, value, platform.key, item.statuses);
          this.persist();
          this.updateRowColors(rowIndex);
        });
        statusWrapper.appendChild(statusSelect);

        statusWrapper.appendChild(this.renderOwnerPicker(statusData, td.dataset.colLabel));

        this.paintCell(td, phase.key, statusSelect.value, platform.key, item.statuses);
        td.appendChild(statusWrapper);
        tr.appendChild(td);
      }
    }

    return tr;
  }

  renderOwnerPicker(statusData, label) {
    const picker = document.createElement("details");
    picker.className = "owner-picker";
    const summary = document.createElement("summary");
    summary.setAttribute("aria-label", `${label}人员，可多选`);
    const updateSummary = () => {
      summary.textContent = statusData.owner.join("、");
      picker.classList.toggle("is-empty", statusData.owner.length === 0);
    };
    updateSummary();
    picker.appendChild(summary);
    const options = document.createElement("div");
    options.className = "owner-options";
    [...new Set([...OWNER_OPTIONS.filter(Boolean), ...statusData.owner])].forEach((owner) => {
      const option = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = statusData.owner.includes(owner);
      checkbox.addEventListener("change", () => {
        statusData.owner = checkbox.checked
          ? [...statusData.owner, owner]
          : statusData.owner.filter((value) => value !== owner);
        updateSummary();
        this.persist();
      });
      option.append(checkbox, document.createTextNode(owner));
      options.appendChild(option);
    });
    picker.appendChild(options);
    picker.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        picker.open = false;
        summary.focus();
      }
    });
    return picker;
  }

  handleCellHover(event) {
    if (this.rowDrag) return;
    const cell = event.target.closest("td, th");
    if (!cell || !this.container.contains(cell)) return;
    if (!cell.dataset.rowId && !cell.dataset.colKey) return;
    if (cell.tagName === "TH" && !cell.dataset.colKey) return;
    this.applyHighlight(cell);
  }

  applyHighlight(cell) {
    this.clearHighlight(false);

    const rowId = cell.dataset.rowId;
    if (rowId) {
      this.highlightedRows = Array.from(
        this.container.querySelectorAll(`tr[data-row-id="${rowId}"]`)
      );
      this.highlightedRows.forEach((row) => row.classList.add("row-highlight"));
    }

    const colKeys = this.extractColKeys(cell);
    this.highlightedHeaders = [];
    colKeys.forEach((key) => {
      const header = this.columnHeaders.get(key);
      if (header) {
        header.classList.add("col-highlight");
        this.highlightedHeaders.push(header);
      }
    });

    const rowLabel = cell.dataset.rowLabel || (rowId ? `第${Number(rowId) + 1}行` : "");
    const colLabel = cell.dataset.colLabel || this.resolveColumnLabel(colKeys);
    this.showIndicator(cell, rowLabel, colLabel);
  }

  extractColKeys(cell) {
    if (cell.dataset.colKey) return [cell.dataset.colKey];
    return [];
  }

  resolveColumnLabel(colKeys) {
    if (!colKeys || colKeys.length === 0) return "";
    const firstKey = colKeys[0];
    const match = Array.from(this.columnHeaders.entries()).find(
      ([key]) => key === firstKey
    );
    if (match) return match[1].textContent || "";
    return "";
  }

  paintCell(cell, phaseKey, statusValue, platformKey, rowStatuses) {
    let colors = STATUS_COLORS[phaseKey]?.[statusValue];

    if (rowStatuses && platformKey) {
      const developmentStatus = rowStatuses.development?.[platformKey]?.value;
      const testingStatus = rowStatuses.testing?.[platformKey]?.value;
      if (phaseKey === "testing" && developmentStatus === "已完成") {
        if (statusValue === "未送测") {
          colors = { bg: "#fee2e2", text: "#991b1b" };
        } else if (statusValue === "已送测") {
          colors = { bg: "#fef9c3", text: "#854d0e" };
        }
      }
      if (phaseKey === "production" && testingStatus === "已出报告") {
        if (statusValue === "未发起") {
          colors = { bg: "#fee2e2", text: "#991b1b" };
        } else if (statusValue === "审批中") {
          colors = { bg: "#fef9c3", text: "#854d0e" };
        }
      }
    }

    if (colors) {
      cell.style.backgroundColor = colors.bg;
      cell.style.color = colors.text;
      const select = cell.querySelector("select");
      if (select) {
        select.style.backgroundColor = colors.bg;
        select.style.color = colors.text;
      }
    } else {
      cell.style.backgroundColor = "transparent";
      cell.style.color = "inherit";
      const select = cell.querySelector("select");
      if (select) {
        select.style.backgroundColor = "transparent";
        select.style.color = "inherit";
      }
    }
  }

  addRequirement() {
    const workspace = this.getActiveWorkspace();
    workspace.requirements.push(createEmptyRequirement());
    this.persist();
    this.renderTable();
  }

  openMoveDialog(item, rowIndex) {
    const dialog = document.getElementById("moveDialog");
    const form = document.getElementById("moveForm");
    const select = document.getElementById("moveTarget");
    const submit = document.getElementById("confirmMove");
    const error = document.getElementById("moveError");
    document.getElementById("moveName").textContent = item.name || item.shortName || `第${rowIndex + 1}条需求`;
    const targets = this.state.workspaces.filter((workspace) => workspace.id !== this.state.activeWorkspaceId);
    select.replaceChildren(new Option("请选择目标需求表", ""),
      ...targets.map((workspace) => new Option(
        workspace.archived ? `归档 / ${workspace.name}` : workspace.name, workspace.id
      )));
    if (targets.length === 1) select.value = targets[0].id;
    error.textContent = "";
    document.getElementById("cancelMove").onclick = () => dialog.close();
    dialog.oncancel = (event) => {
      if (form.inert) event.preventDefault();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (form.inert) return;
      form.inert = true;
      submit.textContent = "正在移动…";
      error.textContent = "";
      try {
        const next = transferRequirement(this.state, item, select.value);
        await saveState(next);
        this.state = next;
        dialog.close();
        this.renderTable();
      } catch (cause) {
        console.error("移动需求失败", cause);
        error.textContent = "移动未确认，请重试。";
      } finally {
        form.inert = false;
        submit.textContent = "确认移动";
      }
    };
    dialog.showModal();
  }

  deleteRequirement(id) {
    const workspace = this.getActiveWorkspace();
    const shouldRemove = confirm("确认删除该需求？");
    if (!shouldRemove) return;
    workspace.requirements = workspace.requirements.filter((item) => item.id !== id);
    this.persist();
    this.renderTable();
  }

  setActiveWorkspace(workspaceId) {
    if (workspaceId === this.state.activeWorkspaceId) return;
    this.state.activeWorkspaceId = workspaceId;
    this.persist();
    this.render();
  }

  selectFolder(folder) {
    const first = this.state.workspaces.find((ws) => ws.archived === (folder === "archive"));
    if (first) this.setActiveWorkspace(first.id);
  }

  async toggleWorkspaceArchive() {
    const card = this.container.closest(".card");
    if (card.inert) return;
    const current = this.getActiveWorkspace();
    const next = {
      ...this.state,
      workspaces: this.state.workspaces.map((ws) => ws === current ? { ...ws, archived: !ws.archived } : ws),
    };
    const button = document.getElementById("archiveWorkspace");
    card.inert = true;
    button.textContent = "正在移动…";
    try {
      await saveState(next);
      this.state = next;
    } catch (error) {
      console.error("移动需求表失败", error);
      alert("移动需求表未确认，请重试");
    } finally {
      card.inert = false;
      this.renderWorkspaceHeader();
      button.focus();
    }
  }

  addWorkspace() {
    const defaultName = `工作空间 ${this.state.workspaces.length + 1}`;
    const name = prompt("请输入新工作空间名称", defaultName);
    if (name === null) return;
    const workspace = createWorkspace(
      name.trim() || defaultName,
      createSampleRequirements()
    );
    this.state.workspaces.push(workspace);
    this.state.activeWorkspaceId = workspace.id;
    this.persist();
    this.render();
  }

  renameWorkspace() {
    const workspace = this.getActiveWorkspace();
    if (!workspace) return;
    const name = prompt("请输入新的工作空间名称", workspace.name || "");
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) {
      alert("名称不能为空");
      return;
    }
    workspace.name = trimmed;
    this.persist();
    this.renderWorkspaceHeader();
    if (this.workView !== "table") this.renderTable();
  }

  deleteWorkspace() {
    if (this.state.workspaces.length <= 1) {
      alert("至少需要保留一个工作空间");
      return;
    }
    const workspace = this.getActiveWorkspace();
    const confirmed = confirm(`确认删除工作空间“${workspace.name}”？`);
    if (!confirmed) return;
    this.state.workspaces = this.state.workspaces.filter(
      (ws) => ws.id !== workspace.id
    );
    if (!this.state.workspaces.some((ws) => ws.id === this.state.activeWorkspaceId)) {
      const next = this.state.workspaces.find((ws) => ws.archived === workspace.archived) || this.state.workspaces[0];
      this.state.activeWorkspaceId = next.id;
    }
    this.ensureWorkspaceAvailability();
    this.persist();
    this.render();
  }

  exportData() {
    const workspace = this.getActiveWorkspace();
    const content = exportWorkspace(workspace);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const safeName = (workspace?.name || "工作空间").replace(/\s+/g, "");
    a.href = url;
    a.download = `${safeName || "工作空间"}-${timestamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const payload = importWorkspacePayload(reader.result);
        if (payload.type === "state") {
          this.state = payload.state;
          this.ensureWorkspaceAvailability();
          this.persist();
          alert("已导入完整的工作空间集合");
          this.render();
          return;
        }
        const workspace = this.getActiveWorkspace();
        workspace.name = payload.workspace.name || workspace.name;
        workspace.requirements = payload.workspace.requirements || [];
        this.persist();
        alert("当前工作空间已覆盖为导入数据");
        this.render();
      } catch (error) {
        console.error("导入失败", error);
        alert("导入失败：" + error.message);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  updateRowColors(rowIndex) {
    const index = typeof rowIndex === "number" ? rowIndex : Number(rowIndex);
    if (Number.isNaN(index)) return;
    const workspace = this.getActiveWorkspace();
    const row = workspace.requirements[index];
    if (!row) return;
    const cells = this.container.querySelectorAll(
      `td.status-cell[data-row-id="${index}"]`
    );
    cells.forEach((cell) => {
      const colKey = cell.dataset.colKey;
      if (!colKey) return;
      const [phaseKey, platformKey] = colKey.split("-");
      if (!phaseKey || !platformKey) return;
      const statusValue = row.statuses?.[phaseKey]?.[platformKey]?.value;
      if (statusValue) {
        this.paintCell(cell, phaseKey, statusValue, platformKey, row.statuses);
      }
    });
  }

  showIndicator(cell, rowLabel, colLabel) {
    if (!this.indicator) return;
    const parts = [];
    if (rowLabel) parts.push(rowLabel);
    if (colLabel) parts.push(colLabel);
    const text = parts.join(" · ");
    if (!text) {
      this.indicator.hidden = true;
      return;
    }
    this.indicator.textContent = text;
    this.indicator.hidden = false;
    const rect = cell.getBoundingClientRect();
    this.indicator.style.top = `${rect.top + window.scrollY - 32}px`;
    this.indicator.style.left = `${rect.left + window.scrollX}px`;
  }

  clearHighlight(hideIndicator = true) {
    this.highlightedRows.forEach((row) => row.classList.remove("row-highlight"));
    this.highlightedHeaders.forEach((header) =>
      header.classList.remove("col-highlight")
    );
    this.highlightedRows = [];
    this.highlightedHeaders = [];
    if (hideIndicator && this.indicator) {
      this.indicator.hidden = true;
    }
  }
}
