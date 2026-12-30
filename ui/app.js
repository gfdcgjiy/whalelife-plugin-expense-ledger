(() => {
  "use strict";
  const API = "/plugins/expense-ledger/api/";
  const PAGE_SIZE = 30;
  const $ = (id) => document.getElementById(id);
  const els = {
    badge: $("countBadge"), statExpense: $("statExpense"), statIncome: $("statIncome"), statBalance: $("statBalance"), statOver: $("statOver"),
    formTitle: $("formTitle"), entryId: $("entryId"), type: $("typeInput"), amount: $("amountInput"), date: $("dateInput"),
    category: $("categoryInput"), suggestions: $("categorySuggestions"), recurring: $("recurringInput"), nextCharge: $("nextChargeInput"),
    note: $("noteInput"), tags: $("tagsInput"), saveBtn: $("saveBtn"), cancelEdit: $("cancelEditBtn"), notice: $("notice"), error: $("error"),
    monthFilter: $("monthFilter"), typeFilter: $("typeFilter"), categoryFilter: $("categoryFilter"), search: $("searchInput"),
    list: $("entryList"), listHint: $("listHint"), pager: $("pager"), pageInfo: $("pageInfo"), prevBtn: $("prevBtn"), nextBtn: $("nextBtn"),
    exportBtn: $("exportBtn"), importFile: $("importFile"), budgetCategory: $("budgetCategory"), budgetAmount: $("budgetAmount"),
    saveBudgetBtn: $("saveBudgetBtn"), bars: $("categoryBars"), summaryHint: $("summaryHint"), upcoming: $("upcomingList"),
    splitTitle: $("splitTitle"), splitTotal: $("splitTotal"), splitPayer: $("splitPayer"), splitParticipants: $("splitParticipants"),
    splitDate: $("splitDate"), splitNote: $("splitNote"), addSplitBtn: $("addSplitBtn"), splitBalances: $("splitBalances"),
    splitList: $("splitList"), settleFrom: $("settleFrom"), settleTo: $("settleTo"), settleAmount: $("settleAmount"), settleDate: $("settleDate"), addSettleBtn: $("addSettleBtn")
  };
  const state = { query: "", type: "all", category: "", month: "", offset: 0, total: 0, items: [], editId: "" };

  function pad(n) { return String(n).padStart(2, "0"); }
  function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function currentMonth() { return todayStr().slice(0, 7); }
  function yuan(cents) { return "¥" + (Number(cents || 0) / 100).toFixed(2); }
  function signedYuan(cents) { const n = Number(cents || 0); return (n > 0 ? "+" : n < 0 ? "-" : "") + "¥" + (Math.abs(n) / 100).toFixed(2); }
  function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined && text !== null) node.textContent = String(text); return node; }
  function setMessage(node, text) { node.textContent = text; node.hidden = !text; }
  function clearMessages() { setMessage(els.notice, ""); setMessage(els.error, ""); }

  async function api(path, body) {
    const res = await fetch(API + path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    let data = null; try { data = await res.json(); } catch { data = null; }
    if (!res.ok || !data || data.ok === false) { const err = new Error((data && data.message) || "操作失败（HTTP " + res.status + "）"); err.code = data && data.error; throw err; }
    return data;
  }
  function splitTags(text) { return String(text || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 10); }
  function cycleLabel(v) { return { weekly: "每周", monthly: "每月", yearly: "每年" }[v] || ""; }

  function resetForm() {
    state.editId = ""; els.entryId.value = "";
    for (const key of ["amount", "category", "note", "tags", "nextCharge"]) els[key].value = "";
    els.type.value = "expense"; els.date.value = todayStr(); els.recurring.value = "none";
    els.formTitle.textContent = "记一笔"; els.saveBtn.textContent = "记入账本"; els.cancelEdit.hidden = true;
  }
  function startEdit(item) {
    state.editId = item.id; els.entryId.value = item.id;
    els.type.value = item.type; els.amount.value = (item.amountCents / 100).toFixed(2); els.date.value = item.date;
    els.category.value = item.category || ""; els.note.value = item.note || ""; els.tags.value = (item.tags || []).join(", ");
    els.recurring.value = item.recurring || "none"; els.nextCharge.value = item.nextChargeDate || "";
    els.formTitle.textContent = "编辑账目"; els.saveBtn.textContent = "保存修改"; els.cancelEdit.hidden = false;
    clearMessages(); els.amount.focus(); els.amount.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function resetSplitForm() {
    for (const key of ["splitTitle", "splitTotal", "splitPayer", "splitParticipants", "splitNote"]) els[key].value = "";
    els.splitDate.value = todayStr();
  }

  async function loadAll(keepNotice) {
    if (!keepNotice) clearMessages();
    try {
      const month = els.monthFilter.value || currentMonth();
      state.month = month;
      const data = await api("list", { query: state.query, type: state.type, category: state.category, month, limit: PAGE_SIZE, offset: state.offset });
      state.items = data.items || []; state.total = data.total || 0;
      els.badge.textContent = (data.totalEntries || 0) + " 笔";
      els.categoryFilter.replaceChildren(new Option("全部分类", ""));
      for (const cat of data.categories || []) els.categoryFilter.append(new Option(cat, cat));
      els.categoryFilter.value = (data.categories || []).includes(state.category) ? state.category : "";
      els.suggestions.replaceChildren();
      for (const cat of data.categories || []) { const opt = document.createElement("option"); opt.value = cat; els.suggestions.append(opt); }
      renderList();
      const [summary, split] = await Promise.all([api("summary", { month }), api("split_list", {})]);
      renderSummary(summary); renderSplits(split);
    } catch (err) { setMessage(els.error, err.message || "加载失败，请刷新重试。"); }
  }

  function renderList() {
    els.list.replaceChildren();
    if (!state.items.length) els.list.append(el("p", "ledger-empty", "这个月还没有符合条件的账目。"));
    for (const item of state.items) {
      const row = el("article", "ledger-entry");
      const top = el("div", "ledger-entry-top");
      const title = el("div", "ledger-entry-title", item.category || (item.type === "income" ? "收入" : "其他"));
      const amount = el("div", "ledger-entry-amount " + item.type, (item.type === "income" ? "+" : "-") + yuan(item.amountCents));
      top.append(title, amount); row.append(top);
      if (item.note) row.append(el("p", "ledger-entry-note", item.note));
      const meta = el("div", "ledger-entry-meta");
      meta.append(el("span", "ledger-pill", item.date));
      if (item.recurring && item.recurring !== "none") meta.append(el("span", "ledger-pill", cycleLabel(item.recurring) + (item.nextChargeDate ? " · 下次 " + item.nextChargeDate : "")));
      for (const tag of item.tags || []) meta.append(el("span", "ledger-pill", "#" + tag));
      row.append(meta);
      const actions = el("div", "ledger-item-actions");
      const editBtn = el("button", "wl-btn wl-btn-ghost ledger-btn-small", "编辑"); editBtn.type = "button"; editBtn.addEventListener("click", () => startEdit(item));
      const delBtn = el("button", "wl-btn wl-btn-ghost ledger-btn-small", "删除"); delBtn.type = "button"; delBtn.addEventListener("click", () => deleteEntry(item));
      actions.append(editBtn, delBtn); row.append(actions);
      els.list.append(row);
    }
    els.listHint.textContent = "本月筛选结果：" + state.total + " 笔" + (state.total > PAGE_SIZE ? "，当前显示第 " + (state.offset + 1) + "–" + Math.min(state.offset + PAGE_SIZE, state.total) + " 笔" : "");
    const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE)); const page = Math.floor(state.offset / PAGE_SIZE) + 1;
    els.pager.hidden = pages <= 1; els.pageInfo.textContent = "第 " + page + " / " + pages + " 页";
    els.prevBtn.disabled = state.offset <= 0; els.nextBtn.disabled = state.offset + PAGE_SIZE >= state.total;
  }

  function renderSummary(s) {
    els.statExpense.textContent = yuan(s.expenseCents); els.statIncome.textContent = yuan(s.incomeCents);
    els.statBalance.textContent = signedYuan(s.balanceCents); els.statOver.textContent = s.overBudgetCount || 0;
    els.bars.replaceChildren();
    const cats = s.byCategory || [];
    if (!cats.length) els.bars.append(el("p", "ledger-empty", "这个月还没有分类支出。"));
    const maxSpent = Math.max(1, ...cats.map((c) => c.cents));
    for (const c of cats) {
      const row = el("div", "ledger-bar-row"); const head = el("div", "ledger-bar-head");
      head.append(el("span", "", c.category));
      let label = yuan(c.cents);
      if (c.budgetCents !== null && c.budgetCents !== undefined) {
        label += " / 预算 " + yuan(c.budgetCents) + (c.overBudget ? " · 超支 " + yuan(Math.abs(c.remainingCents)) : " · 剩余 " + yuan(c.remainingCents));
      }
      head.append(el("span", "", label)); row.append(head);
      const track = el("div", "ledger-bar-track"); const fill = el("div", "ledger-bar-fill" + (c.overBudget ? " over" : ""));
      const pct = c.budgetCents ? Math.min(100, Math.round((c.cents / c.budgetCents) * 100)) : Math.round((c.cents / maxSpent) * 70);
      fill.style.width = Math.max(c.cents > 0 ? 4 : 0, pct) + "%"; track.append(fill); row.append(track); els.bars.append(row);
    }
    els.summaryHint.textContent = s.month + "：总预算 " + yuan(s.budgetTotalCents) + "，已用 " + yuan(s.budgetSpentCents) + (s.overBudgetCount ? "，有 " + s.overBudgetCount + " 个分类超支。" : "。");
    els.upcoming.replaceChildren();
    if (!(s.upcoming || []).length) els.upcoming.append(el("p", "ledger-empty", "未来 " + (s.upcomingDays || 30) + " 天没有周期扣费。"));
    for (const u of s.upcoming || []) {
      const item = el("div", "ledger-upcoming-item");
      const info = el("div", "");
      info.append(el("div", "ledger-entry-title", u.category + (u.note ? " · " + u.note : "")));
      info.append(el("div", "wl-hint", u.nextDate + "（" + (u.daysUntil === 0 ? "今天" : u.daysUntil + " 天后") + "）· " + cycleLabel(u.recurring)));
      item.append(info, el("div", "ledger-entry-amount expense", yuan(u.amountCents))); els.upcoming.append(item);
    }
  }

  function renderSplits(data) {
    els.splitBalances.replaceChildren();
    if (!(data.balances || []).length) els.splitBalances.append(el("p", "wl-hint", "目前没有未结清的 AA 余额。"));
    for (const b of data.balances || []) {
      const cls = b.netCents > 0 ? " positive" : " negative";
      els.splitBalances.append(el("span", "ledger-balance" + cls, b.person + " " + signedYuan(b.netCents) + (b.netCents > 0 ? "（应收）" : "（应付）")));
    }
    els.splitList.replaceChildren();
    for (const split of data.splits || []) {
      const row = el("article", "ledger-entry");
      const top = el("div", "ledger-entry-top");
      top.append(el("div", "ledger-entry-title", split.title + " · " + split.payer + " 先付"), el("div", "ledger-entry-amount", yuan(split.totalCents)));
      row.append(top);
      row.append(el("p", "ledger-entry-note", split.participants.join("、") + (split.note ? " · " + split.note : "")));
      const meta = el("div", "ledger-entry-meta"); meta.append(el("span", "ledger-pill", split.date)); row.append(meta);
      const actions = el("div", "ledger-item-actions");
      const del = el("button", "wl-btn wl-btn-ghost ledger-btn-small", "删除分账"); del.type = "button";
      del.addEventListener("click", async () => {
        if (!window.confirm("确定删除「" + split.title + "」这笔分账吗？")) return;
        try { clearMessages(); await api("split_delete", { id: split.id, confirm: true }); await loadAll(true); setMessage(els.notice, "已删除这笔分账。"); }
        catch (err) { setMessage(els.error, err.message || "删除失败。"); }
      });
      actions.append(del); row.append(actions); els.splitList.append(row);
    }
  }

  async function saveEntry() {
    const payload = {
      type: els.type.value, amount: els.amount.value.trim(), date: els.date.value,
      category: els.category.value.trim(), note: els.note.value.trim(), tags: splitTags(els.tags.value),
      recurring: els.recurring.value, nextChargeDate: els.nextCharge.value
    };
    if (!payload.amount) { setMessage(els.error, "请填写金额。"); els.amount.focus(); return; }
    if (payload.type === "income") { payload.recurring = "none"; payload.nextChargeDate = ""; }
    if (payload.recurring === "none") payload.nextChargeDate = "";
    try {
      clearMessages(); els.saveBtn.disabled = true;
      const editing = !!state.editId;
      const body = editing ? { id: state.editId, ...payload } : payload;
      await api("save", body);
      resetForm(); state.offset = 0;
      await loadAll(true); setMessage(els.notice, editing ? "已保存修改。" : "已记入账本。");
    } catch (err) { setMessage(els.error, err.message || "保存失败。"); }
    finally { els.saveBtn.disabled = false; }
  }

  async function deleteEntry(item) {
    if (!window.confirm("确定永久删除这笔账（" + item.date + " " + yuan(item.amountCents) + "）吗？")) return;
    try { clearMessages(); await api("delete", { id: item.id, confirm: true }); if (state.editId === item.id) resetForm(); await loadAll(true); setMessage(els.notice, "已删除这笔账。"); }
    catch (err) { setMessage(els.error, err.message || "删除失败。"); }
  }

  async function saveBudget() {
    const category = els.budgetCategory.value.trim();
    const amount = els.budgetAmount.value.trim();
    if (!category) { setMessage(els.error, "请填写要设置预算的分类。"); return; }
    if (amount === "") { setMessage(els.error, "请填写预算金额，填 0 表示取消预算。"); return; }
    try { clearMessages(); await api("budget", { category, monthlyAmount: amount }); els.budgetAmount.value = ""; await loadAll(true); setMessage(els.notice, "预算已保存。"); }
    catch (err) { setMessage(els.error, err.message || "预算保存失败。"); }
  }

  async function addSplit() {
    const participants = els.splitParticipants.value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
    try {
      clearMessages();
      await api("split_add", { title: els.splitTitle.value.trim(), total: els.splitTotal.value.trim(), payer: els.splitPayer.value.trim(), participants, date: els.splitDate.value, note: els.splitNote.value.trim() });
      resetSplitForm(); await loadAll(true); setMessage(els.notice, "AA 分账已记下。");
    } catch (err) { setMessage(els.error, err.message || "分账保存失败。"); }
  }

  async function addSettle() {
    try {
      clearMessages();
      await api("settle", { from: els.settleFrom.value.trim(), to: els.settleTo.value.trim(), amount: els.settleAmount.value.trim(), date: els.settleDate.value });
      els.settleAmount.value = ""; await loadAll(true); setMessage(els.notice, "结算已记入。");
    } catch (err) { setMessage(els.error, err.message || "结算保存失败。"); }
  }

  let searchTimer = null;
  els.search.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.query = els.search.value.trim(); state.offset = 0; loadAll(); }, 250); });
  els.monthFilter.addEventListener("change", () => { state.offset = 0; loadAll(); });
  els.typeFilter.addEventListener("change", () => { state.type = els.typeFilter.value; state.offset = 0; loadAll(); });
  els.categoryFilter.addEventListener("change", () => { state.category = els.categoryFilter.value; state.offset = 0; loadAll(); });
  els.saveBtn.addEventListener("click", saveEntry);
  els.cancelEdit.addEventListener("click", () => { resetForm(); clearMessages(); });
  els.amount.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveEntry(); } });
  els.saveBudgetBtn.addEventListener("click", saveBudget);
  els.addSplitBtn.addEventListener("click", addSplit);
  els.addSettleBtn.addEventListener("click", addSettle);
  els.prevBtn.addEventListener("click", () => { if (state.offset > 0) { state.offset = Math.max(0, state.offset - PAGE_SIZE); loadAll(); } });
  els.nextBtn.addEventListener("click", () => { if (state.offset + PAGE_SIZE < state.total) { state.offset += PAGE_SIZE; loadAll(); } });
  els.exportBtn.addEventListener("click", async () => {
    try {
      clearMessages(); const data = await api("export", {});
      const payload = { format: data.format, version: data.version, exportedAt: data.exportedAt, entries: data.entries, budgets: data.budgets, splits: data.splits, settlements: data.settlements };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = "小账房-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(els.notice, "已导出 JSON。");
    } catch (err) { setMessage(els.error, err.message || "导出失败。"); }
  });
  els.importFile.addEventListener("change", async () => {
    const file = els.importFile.files && els.importFile.files[0]; if (!file) return;
    try {
      clearMessages();
      if (file.size > 32 * 1024 * 1024) throw new Error("导入文件不能超过 32MB。");
      let parsed; try { parsed = JSON.parse(await file.text()); } catch { throw new Error("导入文件不是有效的 JSON。"); }
      const result = await api("import", { data: parsed, mode: "merge" });
      await loadAll(true); setMessage(els.notice, "导入完成：共 " + result.result.entries + " 笔账、" + result.result.splits + " 笔分账。");
    } catch (err) { setMessage(els.error, err.message || "导入失败。"); }
    finally { els.importFile.value = ""; }
  });

  els.monthFilter.value = currentMonth(); els.date.value = todayStr(); els.splitDate.value = todayStr(); els.settleDate.value = todayStr();
  loadAll();
})();