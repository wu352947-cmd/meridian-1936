/**
 * Pure Division Template Store & Validation Helpers (Sandbox Batch S3).
 * Keeps builtin seeding, save/delete checks, and deterministic hashing modular and testable.
 */
import type { BrigadeType } from '../data/brigadeTemplates';
import type { DivisionKind } from '../data/divisionKinds';
import {
  BUILTIN_DIVISION_TEMPLATE_SPECS,
  DIVISION_TEMPLATE_RULES,
  resolveDivisionKindForTemplate,
  validateDivisionTemplateSlots,
} from '../data/divisionTemplateRules';
import type { DivisionTemplate } from './armyTypes';

export interface SaveTemplateInput {
  id?: number | null;
  nameZh: string;
  kind?: DivisionKind | null;
  slots: readonly BrigadeType[];
  createdTick: number;
}

export interface TemplateOpResult {
  ok: boolean;
  template?: DivisionTemplate;
  reasonZh?: string;
}

export class DivisionTemplateStore {
  private templates: DivisionTemplate[] = [];
  private byId = new Map<number, DivisionTemplate>();
  private nextId = 1;

  reset(ownerTags: readonly string[]): void {
    this.templates = [];
    this.byId.clear();
    this.nextId = 1;
    for (const tag of ownerTags) {
      this.ensureBuiltinsFor(tag);
    }
  }

  ensureBuiltinsFor(owner: string): void {
    const existingKeys = new Set<string>();
    for (const t of this.templates) {
      if (t.owner === owner && t.builtin) existingKeys.add(`${t.kind}:${t.nameZh}`);
    }
    for (const spec of BUILTIN_DIVISION_TEMPLATE_SPECS) {
      const k = `${spec.kind}:${spec.nameZh}`;
      if (existingKeys.has(k)) continue;
      const tmpl: DivisionTemplate = {
        id: this.nextId++,
        owner,
        nameZh: spec.nameZh,
        kind: spec.kind,
        slots: [...spec.slots],
        builtin: true,
        createdTick: 0,
      };
      this.templates.push(tmpl);
      this.byId.set(tmpl.id, tmpl);
    }
  }

  get(id: number): DivisionTemplate | undefined {
    return this.byId.get(id);
  }

  getAll(): readonly DivisionTemplate[] {
    return this.templates;
  }

  getForOwner(owner: string): DivisionTemplate[] {
    return this.templates.filter((t) => t.owner === owner);
  }

  getBuiltinForOwner(owner: string, kind: DivisionKind): DivisionTemplate | undefined {
    return this.templates.find((t) => t.owner === owner && t.builtin && t.kind === kind);
  }

  countCustomForOwner(owner: string): number {
    let n = 0;
    for (const t of this.templates) {
      if (t.owner === owner && !t.builtin) n += 1;
    }
    return n;
  }

  hasCustomTemplates(): boolean {
    for (const t of this.templates) {
      if (!t.builtin) return true;
    }
    return false;
  }

  save(owner: string, inp: SaveTemplateInput): TemplateOpResult {
    this.ensureBuiltinsFor(owner);
    const cleanName = (inp.nameZh ?? '').trim().slice(0, DIVISION_TEMPLATE_RULES.MAX_NAME_LEN);
    if (!cleanName) return { ok: false, reasonZh: '范本名称不能为空' };

    const check = validateDivisionTemplateSlots(inp.slots);
    if (!check.ok) {
      return { ok: false, reasonZh: check.errors[0]?.reasonZh ?? '旅槽配置不符合规范' };
    }
    const slotsCopy = [...inp.slots];
    const kind = resolveDivisionKindForTemplate(slotsCopy, inp.kind);

    if (typeof inp.id === 'number' && inp.id > 0) {
      const existing = this.byId.get(inp.id);
      if (!existing || existing.owner !== owner) {
        return { ok: false, reasonZh: '目标范本不存在或无权限修改' };
      }
      if (existing.builtin) {
        return { ok: false, reasonZh: '内置标准范本不可覆盖，请另存为副本' };
      }
      existing.nameZh = cleanName;
      existing.kind = kind;
      existing.slots = slotsCopy;
      return { ok: true, template: existing };
    }

    if (this.countCustomForOwner(owner) >= DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION) {
      return { ok: false, reasonZh: `自定义范本已达上限（${DIVISION_TEMPLATE_RULES.MAX_CUSTOM_PER_NATION}）` };
    }
    const created: DivisionTemplate = {
      id: this.nextId++,
      owner,
      nameZh: cleanName,
      kind,
      slots: slotsCopy,
      builtin: false,
      createdTick: Math.max(0, Math.trunc(inp.createdTick)),
    };
    this.templates.push(created);
    this.byId.set(created.id, created);
    return { ok: true, template: created };
  }

  delete(owner: string, templateId: number, isInUse: (id: number) => boolean): TemplateOpResult {
    const existing = this.byId.get(templateId);
    if (!existing || existing.owner !== owner) {
      return { ok: false, reasonZh: '范本不存在' };
    }
    if (existing.builtin) {
      return { ok: false, reasonZh: '内置标准范本不可删除' };
    }
    if (isInUse(templateId)) {
      return { ok: false, reasonZh: '该范本正在被训练队列或改组师引用，暂不可删除' };
    }
    this.byId.delete(templateId);
    this.templates = this.templates.filter((t) => t.id !== templateId);
    return { ok: true, template: existing };
  }

  exportAll(): DivisionTemplate[] {
    return this.templates.map((t) => ({ ...t, slots: [...t.slots] }));
  }

  importAll(list: readonly DivisionTemplate[], ensureOwners: readonly string[]): void {
    this.templates = [];
    this.byId.clear();
    let maxId = 0;
    for (const raw of list) {
      const copy: DivisionTemplate = {
        id: raw.id,
        owner: raw.owner,
        nameZh: raw.nameZh,
        kind: raw.kind,
        slots: [...raw.slots],
        builtin: Boolean(raw.builtin),
        createdTick: typeof raw.createdTick === 'number' ? raw.createdTick : 0,
      };
      this.templates.push(copy);
      this.byId.set(copy.id, copy);
      if (copy.id > maxId) maxId = copy.id;
    }
    this.nextId = maxId + 1;
    for (const tag of ensureOwners) this.ensureBuiltinsFor(tag);
  }

  /** Mix only custom templates into state hash so untouched S2 runs stay bit-identical. */
  mixCustomHash(mix: (v: number) => void): void {
    const custom = this.templates.filter((t) => !t.builtin);
    if (custom.length === 0) return;
    mix(0x53330001);
    mix(custom.length);
    for (const t of custom) {
      mix(t.id + (t.createdTick << 10) + (t.slots.length << 24));
      for (let i = 0; i < t.slots.length; i++) {
        mix((i << 8) ^ t.slots[i]!.charCodeAt(0) ^ (t.slots[i]!.charCodeAt(1) << 16));
      }
      for (let i = 0; i < t.nameZh.length; i++) {
        mix(t.nameZh.charCodeAt(i) + (i << 16));
      }
    }
  }
}
