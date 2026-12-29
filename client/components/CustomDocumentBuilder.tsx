import { Fragment } from "react";
import {
  createCustomBlock,
  type CustomBlock,
  type CustomHeadingLevel,
  type CustomPage,
  type CustomTableBlock,
  type NewCustomBlock,
} from "@/lib/customDocument";

interface CustomDocumentBuilderProps {
  name: string;
  onNameChange: (name: string) => void;
  pages: CustomPage[];
  onPagesChange: (pages: CustomPage[]) => void;
}

const MAX_TABLE_COLUMNS = 12;

const HEADING_LABELS: Record<CustomHeadingLevel, string> = {
  1: "عنوان رئيسي",
  2: "عنوان ثانوي",
  3: "عنوان فرعي",
};

const ADD_BUTTONS: { label: string; spec: NewCustomBlock }[] = [
  { label: "+ عنوان رئيسي", spec: { kind: "heading", level: 1 } },
  { label: "+ عنوان ثانوي", spec: { kind: "heading", level: 2 } },
  { label: "+ عنوان فرعي", spec: { kind: "heading", level: 3 } },
  { label: "+ فقرة", spec: { kind: "paragraph" } },
  { label: "+ جدول", spec: { kind: "table" } },
];

const inputClass =
  "w-full rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white";
const toolClass = "btn btn-ghost px-3 py-1 text-sm font-bold disabled:opacity-40";

const blockLabel = (block: CustomBlock) => {
  if (block.kind === "heading") return HEADING_LABELS[block.level];
  if (block.kind === "paragraph") return "فقرة";
  return "جدول";
};

function TableEditor({ table, onChange }: { table: CustomTableBlock; onChange: (table: CustomTableBlock) => void }) {
  const columnCount = table.columns.length;
  const gridStyle = { gridTemplateColumns: `repeat(${columnCount}, minmax(120px, 1fr)) auto` };

  const setColumn = (index: number, value: string) =>
    onChange({ ...table, columns: table.columns.map((column, i) => (i === index ? value : column)) });
  const setCell = (rowIndex: number, cellIndex: number, value: string) =>
    onChange({
      ...table,
      rows: table.rows.map((row, r) => (r === rowIndex ? row.map((cell, c) => (c === cellIndex ? value : cell)) : row)),
    });
  const addColumn = () =>
    onChange({ ...table, columns: [...table.columns, ""], rows: table.rows.map((row) => [...row, ""]) });
  const removeColumn = (index: number) => {
    if (columnCount <= 1) return;
    onChange({
      ...table,
      columns: table.columns.filter((_, i) => i !== index),
      rows: table.rows.map((row) => row.filter((_, i) => i !== index)),
    });
  };
  const addRow = () => onChange({ ...table, rows: [...table.rows, table.columns.map(() => "")] });
  const removeRow = (rowIndex: number) => onChange({ ...table, rows: table.rows.filter((_, i) => i !== rowIndex) });

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <div className="grid min-w-full gap-2" style={gridStyle}>
          {table.columns.map((column, index) => (
            <input
              key={index}
              value={column}
              placeholder={`عمود ${index + 1}`}
              onChange={(event) => setColumn(index, event.target.value)}
              className={`${inputClass} font-bold`}
            />
          ))}
          <span />
          {table.rows.map((row, rowIndex) => (
            <Fragment key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <input
                  key={cellIndex}
                  value={cell}
                  onChange={(event) => setCell(rowIndex, cellIndex, event.target.value)}
                  className={inputClass}
                />
              ))}
              <button type="button" onClick={() => removeRow(rowIndex)} className={toolClass}>
                حذف السطر
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={addRow} className="btn btn-secondary px-4 py-2 text-sm">
          + إضافة سطر
        </button>
        <button
          type="button"
          onClick={addColumn}
          disabled={columnCount >= MAX_TABLE_COLUMNS}
          className="btn btn-secondary px-4 py-2 text-sm disabled:opacity-40"
        >
          + إضافة عمود
        </button>
        {columnCount > 1 && (
          <div className="flex flex-wrap gap-2">
            {table.columns.map((_, index) => (
              <button key={index} type="button" onClick={() => removeColumn(index)} className={toolClass}>
                حذف العمود {index + 1}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BlockEditor({ block, onChange }: { block: CustomBlock; onChange: (block: CustomBlock) => void }) {
  if (block.kind === "heading") {
    return (
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <select
          value={block.level}
          onChange={(event) => onChange({ ...block, level: Number(event.target.value) as CustomHeadingLevel })}
          className={inputClass}
        >
          {([1, 2, 3] as CustomHeadingLevel[]).map((level) => (
            <option key={level} value={level}>
              {HEADING_LABELS[level]}
            </option>
          ))}
        </select>
        <input
          value={block.text}
          onChange={(event) => onChange({ ...block, text: event.target.value })}
          className={inputClass}
        />
      </div>
    );
  }
  if (block.kind === "paragraph") {
    return (
      <textarea
        rows={4}
        value={block.text}
        onChange={(event) => onChange({ ...block, text: event.target.value })}
        className={`${inputClass} resize-y`}
      />
    );
  }
  return <TableEditor table={block} onChange={onChange} />;
}

export default function CustomDocumentBuilder({ name, onNameChange, pages, onPagesChange }: CustomDocumentBuilderProps) {
  const updatePage = (pageIndex: number, update: (page: CustomPage) => CustomPage) =>
    onPagesChange(pages.map((page, index) => (index === pageIndex ? update(page) : page)));

  const updateBlock = (pageIndex: number, blockIndex: number, block: CustomBlock) =>
    updatePage(pageIndex, (page) => page.map((current, index) => (index === blockIndex ? block : current)));

  const addBlock = (pageIndex: number, spec: NewCustomBlock) =>
    updatePage(pageIndex, (page) => [...page, createCustomBlock(spec)]);

  const moveBlock = (pageIndex: number, blockIndex: number, direction: -1 | 1) =>
    updatePage(pageIndex, (page) => {
      const target = blockIndex + direction;
      if (target < 0 || target >= page.length) return page;
      const next = [...page];
      [next[blockIndex], next[target]] = [next[target], next[blockIndex]];
      return next;
    });

  const removeBlock = (pageIndex: number, blockIndex: number) =>
    updatePage(pageIndex, (page) => page.filter((_, index) => index !== blockIndex));

  const addPage = () => onPagesChange([...pages, []]);

  const removePage = (pageIndex: number) => {
    if (pages.length <= 1) return;
    onPagesChange(pages.filter((_, index) => index !== pageIndex));
  };

  return (
    <div className="space-y-6">
      <section className="shm-card space-y-4">
        <label className="block space-y-2">
          <span className="block text-sm font-bold text-brand-900/70">اسم الملف</span>
          <input value={name} onChange={(event) => onNameChange(event.target.value)} className={inputClass} />
        </label>
      </section>

      {pages.map((page, pageIndex) => (
        <section key={pageIndex} className="shm-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-black text-gray-800">الصفحة {pageIndex + 1}</h2>
            {pages.length > 1 && (
              <button type="button" onClick={() => removePage(pageIndex)} className={toolClass}>
                حذف الصفحة
              </button>
            )}
          </div>

          {page.map((block, blockIndex) => (
            <div key={block.id} className="space-y-3 rounded-xl border border-brand-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-brand-900/70">{blockLabel(block)}</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => moveBlock(pageIndex, blockIndex, -1)}
                    disabled={blockIndex === 0}
                    className={toolClass}
                  >
                    أعلى
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBlock(pageIndex, blockIndex, 1)}
                    disabled={blockIndex === page.length - 1}
                    className={toolClass}
                  >
                    أسفل
                  </button>
                  <button type="button" onClick={() => removeBlock(pageIndex, blockIndex)} className={toolClass}>
                    حذف
                  </button>
                </div>
              </div>
              <BlockEditor block={block} onChange={(next) => updateBlock(pageIndex, blockIndex, next)} />
            </div>
          ))}

          <div className="flex flex-wrap gap-2 border-t border-brand-100 pt-4">
            {ADD_BUTTONS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => addBlock(pageIndex, item.spec)}
                className="btn btn-secondary px-4 py-2 text-sm"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>
      ))}

      <button type="button" onClick={addPage} className="btn btn-secondary px-4 py-2 text-sm">
        + إضافة صفحة
      </button>
    </div>
  );
}
