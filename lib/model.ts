/*! 小账房 expense-ledger · 数据模型与校验。
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import { randomBytes } from "node:crypto";

export type EntryType = "expense" | "income";
export type Cycle = "none" | "weekly" | "monthly" | "yearly";
export type ExpenseErrorCode = "invalid" | "not_found" | "limit";

export const TYPES: readonly EntryType[] = ["expense", "income"];
export const CYCLES: readonly Cycle[] = ["none", "weekly", "monthly", "yearly"];
export const MAX_ENTRIES = 20000;
export const MAX_SPLITS = 1000;
export const MAX_SETTLEMENTS = 5000;
export const MAX_BUDGETS = 100;
export const MAX_NOTE = 500;
export const MAX_CATEGORY = 30;
export const MAX_PERSON = 30;

/** Define own data property safely, including keys like "__proto__". */
function safeSetBudget(target: Record<string, number>, key: string, value: number): void {
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}

export type ExpenseEntry = {
  id: string;
  type: EntryType;
  amountCents: number;
  date: string;
  category: string;
  note: string;
  tags: string[];
  recurring: Cycle;
  nextChargeDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SplitBill = {
  id: string;
  title: string;
  date: string;
  totalCents: number;
  payer: string;
  participants: string[];
  note: string;
  createdAt: string;
  updatedAt: string;
};

export type Settlement = {
  id: string;
  date: string;
  from: string;
  to: string;
  amountCents: number;
  note: string;
  createdAt: string;
};

export type ExpenseData = {
  schemaVersion: 1;
  revision: number;
  entries: ExpenseEntry[];
  budgets: Record<string, number>;
  splits: SplitBill[];
  settlements: Settlement[];
};

export type ExpenseStorage = {
  load: () => Promise<unknown>;
  save: (data: ExpenseData) => Promise<void>;
};

export class ExpenseError extends Error {
  code: ExpenseErrorCode;
  details?: Record<string, unknown>;
  constructor(code: ExpenseErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ExpenseError";
    this.code = code;
    this.details = details;
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidMonth(value: unknown): value is string {
  return typeof value === "string" && MONTH_RE.test(value);
}

function nowIso(now: number): string { return new Date(now).toISOString(); }

export function todayString(now = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateToUtc(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function utcToDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(date: string, days: number): string {
  const d = dateToUtc(date); d.setUTCDate(d.getUTCDate() + days); return utcToDate(d);
}

export function shiftDate(date: string, cycle: Cycle): string {
  if (cycle === "weekly") return addDays(date, 7);
  if (cycle === "yearly") {
    const [y, m, day] = date.split("-").map(Number);
    const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
    return `${String(y + 1).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
  }
  if (cycle === "monthly") {
    const [y, m, day] = date.split("-").map(Number);
    const target = new Date(Date.UTC(y, m - 1, 1)); target.setUTCMonth(target.getUTCMonth() + 1);
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(day, last));
    return utcToDate(target);
  }
  return date;
}

/** Advance a date by cycle until it is on or after `today` (bounded for corrupted far-past dates). */
export function nextFutureDate(date: string, cycle: Cycle, today: string): string {
  let value = date;
  for (let i = 0; i < 600 && value < today; i++) value = shiftDate(value, cycle);
  return value;
}

function daysBetween(from: string, to: string): number {
  return Math.round((dateToUtc(to).getTime() - dateToUtc(from).getTime()) / 86400000);
}

function cleanString(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/\r\n?/g, "\n").trim()).slice(0, max).join("");
}

function cleanRequired(value: unknown, max: number, label: string): string {
  const text = cleanString(value, max);
  if (!text) throw new ExpenseError("invalid", `${label}不能为空。`);
  return text;
}

function cleanTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,，]/) : null;
  if (!list) throw new ExpenseError("invalid", "标签格式无效。");
  const result: string[] = [];
  for (const raw of list) {
    const tag = cleanString(raw, 24);
    if (tag && !result.includes(tag)) result.push(tag);
    if (result.length >= 10) break;
  }
  return result;
}

function parseCents(value: unknown, label = "金额"): number {
  let n: number;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && /^\d{1,10}(\.\d{1,2})?$/.test(value.trim())) n = Number(value.trim());
  else throw new ExpenseError("invalid", `${label}格式无效，应为最多两位小数的正数。`);
  if (!Number.isFinite(n) || n <= 0) throw new ExpenseError("invalid", `${label}必须大于 0。`);
  const cents = Math.round(n * 100);
  if (Math.abs(n * 100 - cents) > 1e-6) throw new ExpenseError("invalid", `${label}最多保留两位小数。`);
  if (cents > 100000000000) throw new ExpenseError("invalid", `${label}过大。`);
  return cents;
}

function parseOptionalCents(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === "" || value === 0 || value === "0" || value === "0.00") return null;
  return parseCents(value, label);
}

function cleanEnum<T extends string>(value: unknown, values: readonly T[], fallback: T, label: string): T {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string" || !values.includes(value as T)) throw new ExpenseError("invalid", `${label}无效。`);
  return value as T;
}

function cleanDate(value: unknown, fallback: string | null, label = "日期"): string | null {
  if (value === undefined || value === null || value === "") return fallback;
  if (!isValidDate(value)) throw new ExpenseError("invalid", `${label}格式应为 YYYY-MM-DD。`);
  return value;
}

function newId(prefix: string): string { return prefix + "_" + randomBytes(6).toString("hex"); }

function cleanEntry(raw: any, fallbackNow: string): ExpenseEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  let amountCents: number;
  try { amountCents = Number.isInteger(raw.amountCents) ? parseCents(raw.amountCents / 100, "金额") : parseCents(raw.amount, "金额"); }
  catch { return null; }
  const date = isValidDate(raw.date) ? raw.date : null;
  if (!date) return null;
  let category = cleanString(raw.category, MAX_CATEGORY) || "其他";
  const type: EntryType = raw.type === "income" ? "income" : "expense";
  let recurring: Cycle = CYCLES.includes(raw.recurring) ? raw.recurring : "none";
  if (type !== "expense") recurring = "none";
  let nextChargeDate = recurring === "none" ? null : cleanDate(raw.nextChargeDate, null);
  if (recurring !== "none" && !nextChargeDate) nextChargeDate = shiftDate(date, recurring);
  const createdAt = typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : fallbackNow;
  const updatedAt = typeof raw.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : createdAt;
  const id = typeof raw.id === "string" && /^ex_[a-f0-9]{8,24}$/.test(raw.id) ? raw.id : newId("ex");
  let tags: string[] = [];
  try { tags = cleanTags(raw.tags ?? []); } catch { tags = []; }
  return {
    id, type, amountCents, date, category,
    note: cleanString(raw.note, MAX_NOTE), tags: tags,
    recurring, nextChargeDate, createdAt, updatedAt,
  };
}

function cleanPerson(value: unknown, label: string): string {
  const person = cleanRequired(value, MAX_PERSON, label);
  return person;
}

function cleanSplit(raw: any, fallbackNow: string): SplitBill | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const totalCents = Number.isInteger(raw.totalCents) ? parseCents(raw.totalCents / 100, "总金额") : parseCents(raw.total, "总金额");
    if (!isValidDate(raw.date)) return null;
    const payer = cleanPerson(raw.payer, "付款人");
    if (!Array.isArray(raw.participants)) return null;
    const participants: string[] = [];
    for (const p of raw.participants) {
      const person = cleanString(p, MAX_PERSON);
      if (person && !participants.includes(person)) participants.push(person);
      if (participants.length >= 20) break;
    }
    if (!participants.includes(payer)) participants.unshift(payer);
    if (participants.length < 2) return null;
    const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : fallbackNow;
    return {
      id: typeof raw.id === "string" && /^sp_[a-f0-9]{8,24}$/.test(raw.id) ? raw.id : newId("sp"),
      title: cleanString(raw.title, 100) || "AA 分账", date: raw.date, totalCents, payer, participants,
      note: cleanString(raw.note, MAX_NOTE), createdAt, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : createdAt,
    };
  } catch { return null; }
}

function cleanSettlement(raw: any, fallbackNow: string): Settlement | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    const amountCents = Number.isInteger(raw.amountCents) ? parseCents(raw.amountCents / 100, "金额") : parseCents(raw.amount, "金额");
    if (!isValidDate(raw.date)) return null;
    const from = cleanPerson(raw.from, "付款人"), to = cleanPerson(raw.to, "收款人");
    if (from === to) return null;
    return {
      id: typeof raw.id === "string" && /^st_[a-f0-9]{8,24}$/.test(raw.id) ? raw.id : newId("st"),
      date: raw.date, from, to, amountCents, note: cleanString(raw.note, MAX_NOTE),
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : fallbackNow,
    };
  } catch { return null; }
}

function defaultData(): ExpenseData {
  return { schemaVersion: 1, revision: 0, entries: [], budgets: {}, splits: [], settlements: [] };
}

export function normalizeExpenseData(raw: unknown): ExpenseData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultData();
  const source = raw as any;
  const fallbackNow = nowIso(Date.now());
  const entries: ExpenseEntry[] = []; const entryIds = new Set<string>();
  for (const item of Array.isArray(source.entries) ? source.entries : []) {
    const entry = cleanEntry(item, fallbackNow);
    if (!entry || entryIds.has(entry.id)) continue;
    entryIds.add(entry.id); entries.push(entry);
    if (entries.length >= MAX_ENTRIES) break;
  }
  const splits: SplitBill[] = []; const splitIds = new Set<string>();
  for (const item of Array.isArray(source.splits) ? source.splits : []) {
    const split = cleanSplit(item, fallbackNow);
    if (!split || splitIds.has(split.id)) continue;
    splitIds.add(split.id); splits.push(split);
    if (splits.length >= MAX_SPLITS) break;
  }
  const settlements: Settlement[] = []; const settlementIds = new Set<string>();
  for (const item of Array.isArray(source.settlements) ? source.settlements : []) {
    const settlement = cleanSettlement(item, fallbackNow);
    if (!settlement || settlementIds.has(settlement.id)) continue;
    settlementIds.add(settlement.id); settlements.push(settlement);
    if (settlements.length >= MAX_SETTLEMENTS) break;
  }
  const budgets: Record<string, number> = {};
  if (source.budgets && typeof source.budgets === "object" && !Array.isArray(source.budgets)) {
    for (const [k, v] of Object.entries(source.budgets).slice(0, MAX_BUDGETS)) {
      const category = cleanString(k, MAX_CATEGORY);
      if (!category || !Number.isInteger(v) || v <= 0) continue;
      safeSetBudget(budgets, category, v);
    }
  }
  return {
    schemaVersion: 1,
    revision: Number.isSafeInteger(source.revision) && source.revision >= 0 ? source.revision : 0,
    entries, budgets, splits, settlements,
  };
}

function entryView(entry: ExpenseEntry) { return { ...entry, tags: [...entry.tags] }; }

export class ExpenseStore {
  private storage: ExpenseStorage;
  private data: ExpenseData | null = null;
  private loading: Promise<ExpenseData> | null = null;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(storage: ExpenseStorage) { this.storage = storage; }

  private async read(): Promise<ExpenseData> {
    if (this.data) return this.data;
    if (!this.loading) {
      this.loading = this.storage.load().then((raw) => { this.data = normalizeExpenseData(raw); return this.data; }).finally(() => { this.loading = null; });
    }
    return this.loading;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writes.then(fn, fn);
    this.writes = run.catch(() => {});
    return run;
  }

  private async mutate(fn: (data: ExpenseData) => void): Promise<ExpenseData> {
    return this.serial(async () => {
      const current = await this.read();
      const draft: ExpenseData = structuredClone(current);
      draft.revision = current.revision + 1;
      fn(draft);
      await this.storage.save(draft);
      this.data = draft;
      return draft;
    });
  }

  async addEntry(input: any, options: { now?: number } = {}) {
    const now = options.now ?? Date.now();
    const stamp = nowIso(now);
    const type = cleanEnum(input?.type, TYPES, "expense", "类型");
    const amountCents = parseCents(input?.amount, "金额");
    const date = cleanDate(input?.date, todayString(now))!;
    const category = cleanString(input?.category, MAX_CATEGORY) || (type === "income" ? "收入" : "其他");
    let recurring = cleanEnum(input?.recurring, CYCLES, "none", "周期");
    if (type !== "expense") recurring = "none";
    let nextChargeDate = cleanDate(input?.nextChargeDate, null, "下次扣费日期");
    if (recurring !== "none" && !nextChargeDate) nextChargeDate = shiftDate(date, recurring);
    if (recurring === "none") nextChargeDate = null;
    const entry: ExpenseEntry = {
      id: newId("ex"), type, amountCents, date, category,
      note: cleanString(input?.note, MAX_NOTE), tags: cleanTags(input?.tags),
      recurring, nextChargeDate, createdAt: stamp, updatedAt: stamp,
    };
    const data = await this.mutate((draft) => {
      if (draft.entries.length >= MAX_ENTRIES) throw new ExpenseError("limit", `小账房最多保存 ${MAX_ENTRIES} 笔账。`);
      draft.entries.unshift(entry);
    });
    return entryView(data.entries[0]);
  }

  async updateEntry(id: string, patch: any, options: { now?: number } = {}) {
    if (typeof id !== "string" || !id.trim()) throw new ExpenseError("invalid", "缺少账目 id。");
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new ExpenseError("invalid", "修改内容格式无效。");
    const stamp = nowIso(options.now ?? Date.now());
    const data = await this.mutate((draft) => {
      const entry = draft.entries.find((e) => e.id === id);
      if (!entry) throw new ExpenseError("not_found", "没有找到这笔账。");
      if (patch.type !== undefined) entry.type = cleanEnum(patch.type, TYPES, entry.type, "类型");
      if (patch.amount !== undefined) entry.amountCents = parseCents(patch.amount, "金额");
      if (patch.date !== undefined) entry.date = cleanDate(patch.date, entry.date)!;
      if (patch.category !== undefined) entry.category = cleanString(patch.category, MAX_CATEGORY) || "其他";
      if (patch.note !== undefined) entry.note = cleanString(patch.note, MAX_NOTE);
      if (patch.tags !== undefined) entry.tags = cleanTags(patch.tags);
      if (patch.recurring !== undefined) entry.recurring = cleanEnum(patch.recurring, CYCLES, entry.recurring, "周期");
      if (patch.nextChargeDate !== undefined) entry.nextChargeDate = cleanDate(patch.nextChargeDate, null, "下次扣费日期");
      if (entry.type !== "expense") { entry.recurring = "none"; entry.nextChargeDate = null; }
      if (entry.recurring !== "none" && !entry.nextChargeDate) entry.nextChargeDate = shiftDate(entry.date, entry.recurring);
      if (entry.recurring === "none") entry.nextChargeDate = null;
      entry.updatedAt = stamp;
    });
    return entryView(data.entries.find((e) => e.id === id)!);
  }

  async removeEntry(id: string, confirm: boolean) {
    if (confirm !== true) throw new ExpenseError("invalid", "删除账目前需要明确确认（confirm: true）。");
    if (typeof id !== "string" || !id.trim()) throw new ExpenseError("invalid", "缺少账目 id。");
    const data = await this.mutate((draft) => {
      const index = draft.entries.findIndex((e) => e.id === id);
      if (index < 0) throw new ExpenseError("not_found", "没有找到这笔账。");
      draft.entries.splice(index, 1);
    });
    return { removed: id, remainingEntries: data.entries.length };
  }

  async listEntries(options: { query?: string; type?: string; category?: string; month?: string; from?: string; to?: string; tag?: string; limit?: number; offset?: number } = {}) {
    const data = await this.read();
    const query = cleanString(options.query, 120).toLowerCase();
    const type = options.type && ["expense", "income", "all"].includes(options.type) ? options.type : "all";
    const category = cleanString(options.category, MAX_CATEGORY);
    const tag = cleanString(options.tag, 24);
    const month = isValidMonth(options.month) ? options.month : "";
    const from = isValidDate(options.from) ? options.from : "";
    const to = isValidDate(options.to) ? options.to : "";
    const limit = Number.isInteger(options.limit) ? Math.min(100, Math.max(1, options.limit!)) : 50;
    const offset = Number.isInteger(options.offset) ? Math.min(100000, Math.max(0, options.offset!)) : 0;
    const filtered = data.entries.filter((e) => {
      if (type !== "all" && e.type !== type) return false;
      if (category && e.category !== category) return false;
      if (tag && !e.tags.includes(tag)) return false;
      if (month && !e.date.startsWith(month + "-")) return false;
      if (from && e.date < from) return false;
      if (to && e.date > to) return false;
      if (query) {
        const hay = [e.category, e.note, ...e.tags].join("\n").toLowerCase();
        if (!query.split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    let incomeCents = 0, expenseCents = 0;
    for (const e of filtered) { if (e.type === "income") incomeCents += e.amountCents; else expenseCents += e.amountCents; }
    const items = filtered.slice(offset, offset + limit).map(entryView);
    const categories = [...new Set(data.entries.map((e) => e.category))].sort();
    const tags = [...new Set(data.entries.flatMap((e) => e.tags))].sort();
    return {
      items, total: filtered.length, limit, offset,
      sum: { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents },
      categories, tags, totalEntries: data.entries.length,
    };
  }

  async summary(monthInput?: string, options: { today?: string; upcomingDays?: number } = {}) {
    const data = await this.read();
    const today = isValidDate(options.today) ? options.today : todayString();
    const month = isValidMonth(monthInput) ? monthInput : today.slice(0, 7);
    const inMonth = data.entries.filter((e) => e.date.startsWith(month + "-"));
    let incomeCents = 0, expenseCents = 0;
    const byCategoryMap = new Map<string, { cents: number; count: number }>();
    for (const e of inMonth) {
      if (e.type === "income") incomeCents += e.amountCents;
      else {
        expenseCents += e.amountCents;
        const c = byCategoryMap.get(e.category) || { cents: 0, count: 0 };
        c.cents += e.amountCents; c.count++; byCategoryMap.set(e.category, c);
      }
    }
    for (const [category, budgetCents] of Object.entries(data.budgets)) {
      if (!byCategoryMap.has(category)) byCategoryMap.set(category, { cents: 0, count: 0 });
    }
    const categories = [...byCategoryMap.entries()].map(([category, c]) => {
      const budgetCents = Object.prototype.hasOwnProperty.call(data.budgets, category) ? data.budgets[category] : null;
      return {
        category, cents: c.cents, count: c.count, budgetCents,
        remainingCents: budgetCents === null ? null : budgetCents - c.cents,
        overBudget: budgetCents !== null && c.cents > budgetCents,
      };
    }).sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category));

    const upcomingDays = Number.isInteger(options.upcomingDays) ? Math.min(365, Math.max(1, options.upcomingDays!)) : 30;
    const upcoming = data.entries.filter((e) => e.type === "expense" && e.recurring !== "none" && e.nextChargeDate).map((e) => {
      const nextDate = nextFutureDate(e.nextChargeDate!, e.recurring, today);
      return {
        id: e.id, category: e.category, note: e.note, amountCents: e.amountCents,
        recurring: e.recurring, nextDate, daysUntil: daysBetween(today, nextDate),
      };
    }).filter((e) => e.daysUntil >= 0 && e.daysUntil <= upcomingDays).sort((a, b) => a.nextDate.localeCompare(b.nextDate) || b.amountCents - a.amountCents);

    const budgetTotalCents = Object.values(data.budgets).reduce((a, b) => a + b, 0);
    const overBudgetCount = categories.filter((c) => c.overBudget).length;
    return {
      month, today, incomeCents, expenseCents, balanceCents: incomeCents - expenseCents,
      byCategory: categories, budgets: { ...data.budgets },
      budgetTotalCents, budgetSpentCents: categories.filter((c) => c.budgetCents !== null).reduce((a, c) => a + c.cents, 0),
      overBudgetCount, upcoming, upcomingDays, totalEntries: data.entries.length,
    };
  }

  async setBudget(categoryInput: unknown, amountInput: unknown) {
    const category = cleanRequired(categoryInput, MAX_CATEGORY, "分类");
    const monthlyCents = parseOptionalCents(amountInput, "月预算");
    const data = await this.mutate((draft) => {
      if (monthlyCents === null) { delete draft.budgets[category]; return; }
      if (!Object.prototype.hasOwnProperty.call(draft.budgets, category) && Object.keys(draft.budgets).length >= MAX_BUDGETS) {
        throw new ExpenseError("limit", `最多设置 ${MAX_BUDGETS} 个分类预算。`);
      }
      safeSetBudget(draft.budgets, category, monthlyCents);
    });
    return { category, monthlyCents, budgets: { ...data.budgets } };
  }

  async addSplit(input: any, options: { now?: number } = {}) {
    const now = options.now ?? Date.now();
    const stamp = nowIso(now);
    const title = cleanString(input?.title, 100) || "AA 分账";
    const date = cleanDate(input?.date, todayString(now))!;
    const totalCents = parseCents(input?.total, "总金额");
    const payer = cleanPerson(input?.payer, "付款人");
    const rawParts = Array.isArray(input?.participants) ? input.participants : typeof input?.participants === "string" ? input.participants.split(/[,，、]/) : [];
    const participants: string[] = [];
    for (const raw of rawParts) {
      const person = cleanString(raw, MAX_PERSON);
      if (person && !participants.includes(person)) participants.push(person);
      if (participants.length >= 20) break;
    }
    if (!participants.includes(payer)) participants.unshift(payer);
    if (participants.length < 2) throw new ExpenseError("invalid", "AA 分账至少需要两位参与者。");
    const split: SplitBill = {
      id: newId("sp"), title, date, totalCents, payer, participants,
      note: cleanString(input?.note, MAX_NOTE), createdAt: stamp, updatedAt: stamp,
    };
    const data = await this.mutate((draft) => {
      if (draft.splits.length >= MAX_SPLITS) throw new ExpenseError("limit", `AA 分账最多保存 ${MAX_SPLITS} 笔。`);
      draft.splits.unshift(split);
    });
    return { split: data.splits[0], balances: this.computeBalances(data) };
  }

  async removeSplit(id: string, confirm: boolean) {
    if (confirm !== true) throw new ExpenseError("invalid", "删除 AA 分账前需要明确确认（confirm: true）。");
    if (typeof id !== "string" || !id.trim()) throw new ExpenseError("invalid", "缺少分账 id。");
    let result: { removed: string; splits: SplitBill[]; balances: { person: string; netCents: number }[] } | null = null;
    await this.mutate((draft) => {
      const index = draft.splits.findIndex((s) => s.id === id);
      if (index < 0) throw new ExpenseError("not_found", "没有找到这笔分账。");
      draft.splits.splice(index, 1);
      result = { removed: id, splits: draft.splits, balances: this.computeBalances(draft) };
    });
    return result!;
  }

  async addSettlement(input: any, options: { now?: number } = {}) {
    const now = options.now ?? Date.now();
    const stamp = nowIso(now);
    const from = cleanPerson(input?.from, "付款人");
    const to = cleanPerson(input?.to, "收款人");
    if (from === to) throw new ExpenseError("invalid", "付款人和收款人不能是同一个人。");
    const amountCents = parseCents(input?.amount, "金额");
    const date = cleanDate(input?.date, todayString(now))!;
    const settlement: Settlement = {
      id: newId("st"), date, from, to, amountCents, note: cleanString(input?.note, MAX_NOTE), createdAt: stamp,
    };
    const data = await this.mutate((draft) => {
      if (draft.settlements.length >= MAX_SETTLEMENTS) throw new ExpenseError("limit", `AA 结算记录最多保存 ${MAX_SETTLEMENTS} 条。`);
      draft.settlements.unshift(settlement);
    });
    return { settlement: data.settlements[0], balances: this.computeBalances(data) };
  }

  private computeBalances(data: ExpenseData) {
    const net = new Map<string, number>();
    const add = (person: string, cents: number) => net.set(person, (net.get(person) ?? 0) + cents);
    for (const split of data.splits) {
      const n = split.participants.length;
      const base = Math.floor(split.totalCents / n);
      const remainder = split.totalCents - base * n;
      add(split.payer, split.totalCents);
      split.participants.forEach((person, index) => add(person, -(base + (index < remainder ? 1 : 0))));
    }
    for (const s of data.settlements) { add(s.from, s.amountCents); add(s.to, -s.amountCents); }
    return [...net.entries()].map(([person, netCents]) => ({ person, netCents })).filter((b) => b.netCents !== 0)
      .sort((a, b) => b.netCents - a.netCents || a.person.localeCompare(b.person));
  }

  async splitOverview() {
    const data = await this.read();
    return {
      splits: data.splits.map((s) => ({ ...s, participants: [...s.participants] })),
      settlements: data.settlements.map((s) => ({ ...s })),
      balances: this.computeBalances(data),
    };
  }

  async exportData() {
    const data = await this.read();
    return { format: "whalelife-expense-ledger", version: 1, exportedAt: new Date().toISOString(), ...structuredClone(data) };
  }

  async importData(raw: any, mode = "merge") {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ExpenseError("invalid", "导入文件不是有效的账本数据。");
    if (!Array.isArray(raw.entries)) throw new ExpenseError("invalid", "导入文件缺少账目列表。");
    if (raw.entries.length > MAX_ENTRIES) throw new ExpenseError("limit", `一次最多导入 ${MAX_ENTRIES} 笔账。`);
    const normalized = normalizeExpenseData(raw);
    if (normalized.entries.length !== raw.entries.length) throw new ExpenseError("invalid", "导入文件中存在无效账目，整批未导入。");
    const data = await this.mutate((draft) => {
      if (mode === "replace") {
        draft.entries = normalized.entries; draft.budgets = normalized.budgets;
        draft.splits = normalized.splits; draft.settlements = normalized.settlements;
        return;
      }
      const ids = new Set(draft.entries.map((e) => e.id));
      for (const entry of normalized.entries) {
        if (draft.entries.length >= MAX_ENTRIES) throw new ExpenseError("limit", `小账房最多保存 ${MAX_ENTRIES} 笔账。`);
        if (ids.has(entry.id)) continue;
        ids.add(entry.id); draft.entries.push(entry);
      }
      for (const [category, cents] of Object.entries(normalized.budgets)) {
        if (!Object.prototype.hasOwnProperty.call(draft.budgets, category) && Object.keys(draft.budgets).length >= MAX_BUDGETS) break;
        safeSetBudget(draft.budgets, category, cents);
      }
      const splitIds = new Set(draft.splits.map((s) => s.id));
      for (const split of normalized.splits) {
        if (draft.splits.length >= MAX_SPLITS) break;
        if (!splitIds.has(split.id)) { splitIds.add(split.id); draft.splits.push(split); }
      }
      const stIds = new Set(draft.settlements.map((s) => s.id));
      for (const st of normalized.settlements) {
        if (draft.settlements.length >= MAX_SETTLEMENTS) break;
        if (!stIds.has(st.id)) { stIds.add(st.id); draft.settlements.push(st); }
      }
    });
    return { entries: data.entries.length, splits: data.splits.length, settlements: data.settlements.length, budgets: Object.keys(data.budgets).length };
  }
}