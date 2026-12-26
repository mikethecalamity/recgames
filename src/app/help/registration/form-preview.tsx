"use client";

import { useState } from "react";
import { Checkbox, Field, Input, Select } from "@/components/ui";
import { chipClass } from "@/components/chip-class";
import { isAsked, priceLines, readPrice, type Answers, type Question, type RegistrationForm } from "@/lib/form-text";

const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0 })}`;

/** The form a guide example makes, to try out: it follows the answers and adds up the price, and sends nothing. */
export function FormPreview({ form }: { form: RegistrationForm }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [tried, setTried] = useState(false);
  const set = (label: string, value: Answers[string]) => setAnswers((a) => ({ ...a, [label]: value }));
  const { settings } = form;
  const price = readPrice(settings.price);
  const lines = priceLines(form, answers);
  const total = lines.reduce((n, l) => n + l.amount, 0);
  const deposit = readPrice(settings.deposit)?.now;
  return (
    <div className="space-y-6 rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800">
      <header className="space-y-1">
        <p className="text-xl font-bold">{form.title}</p>
        {form.intro.map((t) => (
          <p key={t} className="text-sm text-neutral-600 dark:text-neutral-400">
            {t}
          </p>
        ))}
        {(settings.closes || settings.limit) && (
          <p className="text-sm text-neutral-500">
            {[settings.closes && `Sign up by ${settings.closes}`, settings.limit].filter(Boolean).join(" · ")}
          </p>
        )}
      </header>
      {form.sections.map((s) => (
        <section key={s.title} className="space-y-4">
          {s.title && <p className="font-semibold">{s.title}</p>}
          {s.items.map((x, i) =>
            x.kind === "text" ? (
              <p key={i} className="text-sm">
                {x.text}
              </p>
            ) : (
              isAsked(form, x, answers) && <Ask key={x.label} q={x} value={answers[x.label]} onChange={(v) => set(x.label, v)} />
            ),
          )}
        </section>
      ))}
      {lines.length > 0 && (
        <dl className="space-y-1 border-t border-neutral-200 pt-4 text-sm tabular-nums dark:border-neutral-800" aria-live="polite">
          {lines.map((l) => (
            <div key={l.label} className="flex justify-between gap-4">
              <dt>{l.label}</dt>
              <dd>{dollars(l.amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 text-base font-semibold">
            <dt>Total</dt>
            <dd>{dollars(total)}</dd>
          </div>
          {deposit && (
            <div className="flex justify-between gap-4 font-medium text-emerald-700 dark:text-emerald-400">
              <dt>Due today</dt>
              <dd>{dollars(Math.min(deposit, total))}</dd>
            </div>
          )}
          {price?.until && (
            <p className="text-neutral-500">
              Early price until {price.until}, then {dollars(price.later!)}
            </p>
          )}
        </dl>
      )}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setTried(true)}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700"
        >
          {lines.length ? `Pay ${dollars(deposit ? Math.min(deposit, total) : total)}` : "Send"}
        </button>
        <p role="status" className="text-center text-sm text-amber-700 dark:text-amber-400">
          {tried && "This is an example, so nothing was sent."}
        </p>
      </div>
    </div>
  );
}

function Ask({ q, value, onChange }: { q: Question; value: Answers[string] | undefined; onChange: (v: Answers[string]) => void }) {
  const label = q.required ? `${q.label} *` : q.label;
  const text = { value: String(value ?? ""), onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  const hint = q.hint ?? undefined;
  switch (q.type) {
    case "pick one":
    case "pick any":
    case "yes or no": {
      const many = q.type === "pick any";
      const picked = [value ?? []].flat() as string[];
      const choices = q.type === "yes or no" ? ["Yes", "No"].map((l) => ({ label: l, adds: 0 })) : q.choices;
      return (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">{label}</legend>
          <div className="flex flex-wrap gap-2 pt-1">
            {choices.map((c) => {
              const on = picked.includes(c.label);
              return (
                <button
                  key={c.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(many ? (on ? picked.filter((p) => p !== c.label) : [...picked, c.label]) : c.label)}
                  className={chipClass(on)}
                >
                  {c.label}
                  {c.adds !== 0 && ` ${c.adds > 0 ? "+" : ""}${dollars(c.adds)}`}
                </button>
              );
            })}
          </div>
          {hint && <p className="text-xs text-neutral-500">{hint}</p>}
        </fieldset>
      );
    }
    case "dropdown":
      return (
        <Field label={label} hint={hint}>
          <Select {...text}>
            <option value="">Pick one</option>
            {q.choices.map((c) => (
              <option key={c.label}>{c.label}</option>
            ))}
          </Select>
        </Field>
      );
    case "checkbox":
      return <Checkbox label={label} hint={hint} checked={value === "Yes"} onChange={(e) => onChange(e.target.checked ? "Yes" : "")} />;
    case "long text":
      return (
        <Field label={label} hint={hint}>
          <textarea
            rows={3}
            {...text}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
        </Field>
      );
    case "captain":
    case "player":
      return <Person legend={label} hint={hint} />;
    case "players":
      return <Roster legend={label} hint={hint} {...q.players!} count={Number(value ?? q.players!.min)} onCount={onChange} />;
    case "file":
      return (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{label}</p>
          <p className="rounded-lg border border-dashed border-neutral-300 px-3 py-4 text-center text-sm text-neutral-500 dark:border-neutral-700">
            Choose a picture or PDF
          </p>
          {hint && <p className="text-xs text-neutral-500">{hint}</p>}
        </div>
      );
    case "signature":
      return (
        <Field label={label} hint={hint ?? "Type your full name. Today's date is added."}>
          <Input {...text} autoComplete="off" className="font-serif text-xl italic" />
        </Field>
      );
    case "team color":
      return (
        <Field label={label} hint={hint}>
          <input type="color" value={String(value ?? "#059669")} onChange={text.onChange} className="block h-10 w-16 rounded-lg" />
        </Field>
      );
    default: {
      const type = ({ email: "email", phone: "tel", number: "number", date: "date" } as Record<string, string>)[q.type] ?? "text";
      return (
        <Field label={label} hint={hint}>
          <Input type={type} {...text} autoComplete="off" />
        </Field>
      );
    }
  }
}

function Person({ legend, hint }: { legend: string; hint?: string }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-3">
        <Input placeholder="First name" aria-label="First name" autoComplete="off" />
        <Input placeholder="Last name" aria-label="Last name" autoComplete="off" />
        <Input placeholder="Email" aria-label="Email" autoComplete="off" />
        <Input placeholder="Phone" aria-label="Phone" autoComplete="off" />
      </div>
      {hint && <p className="text-xs text-neutral-500">{hint}</p>}
    </fieldset>
  );
}

function Roster({
  legend,
  hint,
  min,
  max,
  count,
  onCount,
}: {
  legend: string;
  hint?: string;
  min: number;
  max: number;
  count: number;
  onCount: (n: number) => void;
}) {
  const link = "text-sm font-medium text-emerald-700 hover:underline disabled:opacity-40 dark:text-emerald-400";
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <p className="text-xs text-neutral-500">
        {count} players. {min} to {max} can sign up. {hint}
      </p>
      {/* The first few: enough to show what a row is */}
      {Array.from({ length: Math.min(count, 3) }, (_, i) => (
        <div key={i} className="grid grid-cols-[1.5rem_1fr_1fr] items-center gap-2">
          <span className="text-sm text-neutral-500 tabular-nums">{i + 1}</span>
          <Input placeholder="Name" aria-label={`Player ${i + 1}'s name`} autoComplete="off" />
          <Input placeholder="Email or phone" aria-label={`Player ${i + 1}'s email or phone`} autoComplete="off" />
        </div>
      ))}
      {count > 3 && <p className="pl-8 text-sm text-neutral-500">and {count - 3} more</p>}
      <div className="flex gap-6 pl-8">
        <button type="button" className={link} disabled={count >= max} onClick={() => onCount(count + 1)}>
          + Add a player
        </button>
        <button type="button" className={link} disabled={count <= min} onClick={() => onCount(count - 1)}>
          Remove one
        </button>
      </div>
    </fieldset>
  );
}
