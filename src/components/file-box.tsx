"use client";

/** A CSV pasted or uploaded, with an example to download. */
export function FileBox({
  label,
  hint,
  example,
  exampleName,
  value,
  onChange,
}: {
  label: string;
  hint: React.ReactNode;
  example: string;
  exampleName: string;
  value: string;
  onChange: (text: string) => void;
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{label}</h3>
      <p className="text-sm text-neutral-500">
        {hint}{" "}
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(example)}`}
          download={exampleName}
          className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        >
          Download an example
        </a>
      </p>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        spellCheck={false}
        placeholder="Paste cells from your spreadsheet here"
        aria-label={label}
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
      <label className="inline-block cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
        Upload a .csv
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            onChange(await f.text());
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}
