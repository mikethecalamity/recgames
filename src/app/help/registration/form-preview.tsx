"use client";

import { useRef, useState } from "react";
import { Checkbox, Field, Input, Select } from "@/components/ui";
import { chipClass } from "@/components/chip-class";
import {
  isAsked,
  isShown,
  paysLater,
  priceLines,
  readPrice,
  type Answers,
  type OpenLeague,
  type Question,
  type RegistrationForm,
} from "@/lib/form-text";

const quiet = "rounded-lg border border-neutral-300 px-4 py-2 font-medium hover:border-emerald-500 dark:border-neutral-700";
const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0 })}`;

/** The form a guide example makes, to try out: it follows the answers and adds up the price, and sends nothing. */
export function FormPreview({ form, leagues = [] }: { form: RegistrationForm; leagues?: OpenLeague[] }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [tried, setTried] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  // Several leagues open: the first page asks which one
  const [league, setLeague] = useState<OpenLeague | null>(null);
  const top = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone, so the keyboard goes to the new page
  const go = (to: OpenLeague | null) => {
    setLeague(to);
    turn(0);
  };
  const [step, setStep] = useState(0);
  const turn = (to: number) => {
    setStep(to);
    setTried(false);
    setMissing(null);
    requestAnimationFrame(() => top.current?.focus({ preventScroll: true }));
  };
  const set = (label: string, value: Answers[string]) => {
    setAnswers((a) => ({ ...a, [label]: value }));
    setMissing(null);
  };
  const { settings } = form;
  const price = readPrice(settings.price);
  const later = paysLater(form, league ?? undefined);
  const manual = later && !league;
  const lines = priceLines(form, answers, league ?? undefined);
  const total = Math.max(
    0,
    lines.reduce((n, l) => n + l.amount, 0),
  );
  const today = later ? 0 : Math.min(readPrice(settings.deposit)?.now ?? total, total);
  // A page each, or everything on one
  const shown = form.sections.filter((s) => isShown(form, s.when, answers));
  const paged = !!settings.pages;
  const last = !paged || step >= shown.length - 1;
  /** On to the next page, once this one's required questions are answered (the ones this example keeps an answer for) */
  const next = () => {
    const open = shown[step].items.find(
      (x) =>
        x.kind === "question" &&
        x.required &&
        !["captain", "roster", "players", "file", "team color"].includes(x.type) &&
        isAsked(form, x, answers) &&
        ![answers[x.label] ?? ""].flat().join("").trim(),
    );
    if (open?.kind === "question") setMissing(open.label);
    else turn(step + 1);
  };
  const box = "space-y-6 rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800";
  if (leagues.length > 1 && !league)
    return (
      <div ref={top} tabIndex={-1} className={`${box} outline-none`}>
        <p className="text-xl font-bold">Which league are you signing up for?</p>
        <ul className="space-y-2">
          {leagues.map((l) => (
            <li key={l.name}>
              <button
                type="button"
                onClick={() => go(l)}
                className="w-full rounded-xl border border-neutral-300 p-3 text-left transition-colors hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-neutral-700 dark:hover:bg-emerald-950/30"
              >
                <span className="block font-semibold">{l.name}</span>
                <span className="block text-sm text-neutral-500 dark:text-neutral-400">
                  {dollars(l.price)} · {l.left ? `${l.left} spot${l.left === 1 ? "" : "s"} left` : "Full, join the waitlist"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div ref={top} tabIndex={-1} className={`${box} outline-none`}>
      {league && (
        <div className="flex items-center justify-between gap-4 rounded-lg bg-neutral-100 px-3 py-2 text-sm dark:bg-neutral-900">
          <span className="font-medium">{league.name}</span>
          <button type="button" onClick={() => go(null)} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Change
          </button>
        </div>
      )}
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
      {shown.map((s, i) => (
        // Every page stays, so what's typed is there after Back
        <section key={form.sections.indexOf(s)} hidden={paged && i !== step} className="space-y-4">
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
      {last && lines.length > 0 && (
        <div
          className="space-y-1 border-t border-neutral-200 pt-4 text-sm tabular-nums dark:border-neutral-800"
          aria-live="polite"
          aria-atomic
        >
          <dl className="space-y-1">
            {lines.map((l) => (
              <div key={l.label} className="flex justify-between gap-4">
                <dt>{l.label}</dt>
                <dd>{dollars(l.amount)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 text-base font-semibold">
              <dt>{later ? "If you get in" : "Total"}</dt>
              <dd>{dollars(total)}</dd>
            </div>
            {today !== total && (
              <div className="flex justify-between gap-4 font-medium text-emerald-700 dark:text-emerald-400">
                <dt>Due today</dt>
                <dd>{dollars(today)}</dd>
              </div>
            )}
          </dl>
          {price?.until && (
            <p className="text-neutral-500">
              Early price until {price.until}, then {dollars(price.later!)}
            </p>
          )}
          {later && settings["pay within"] && (
            <p className="text-neutral-500">We&apos;ll send your captain a payment request, due in {settings["pay within"]}</p>
          )}
        </div>
      )}
      {paged && (
        <div className="flex items-center justify-between gap-4 text-sm">
          <button type="button" disabled={!step} onClick={() => turn(step - 1)} className={`${quiet} disabled:invisible`}>
            Back
          </button>
          <span className="text-neutral-500">
            Page {step + 1} of {shown.length}
          </span>
          <button type="button" disabled={last} onClick={next} className={`${quiet} disabled:invisible`}>
            Next
          </button>
        </div>
      )}
      {missing && !last && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Answer this first: {missing}
        </p>
      )}
      <div className={last ? "space-y-2" : "hidden"}>
        <button
          type="button"
          onClick={() => setTried(true)}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700"
        >
          {manual ? "Ask for a spot" : later ? "Join the waitlist" : today > 0 ? `Pay ${dollars(today)}` : "Sign up"}
        </button>
        <p role="status" className="text-center text-sm text-amber-700 dark:text-amber-400">
          {tried && "This is an example, so nothing was sent."}
        </p>
      </div>
    </div>
  );
}

function Ask({ q, value, onChange }: { q: Question; value: Answers[string] | undefined; onChange: (v: Answers[string]) => void }) {
  const required = q.required || undefined;
  const label = q.required ? `${q.label} *` : q.label;
  const text = { required, value: String(value ?? ""), onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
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
      return (
        <Checkbox
          label={label}
          hint={hint}
          required={required}
          checked={value === "Yes"}
          onChange={(e) => onChange(e.target.checked ? "Yes" : "")}
        />
      );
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
      return (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{label}</p>
          <div className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-800">
            <p className="font-medium">Robin Vale</p>
            <p className="text-sm text-neutral-500">robin@example.com · 555-0100</p>
          </div>
          <p className="text-xs text-neutral-500">{hint ?? "From your account"}</p>
        </div>
      );
    case "roster":
    case "players":
      return (
        <Roster
          legend={label}
          hint={hint}
          contacts={q.type === "players"}
          {...q.count!}
          count={Number(value ?? q.count!.min)}
          onCount={onChange}
        />
      );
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

function Roster({
  legend,
  hint,
  contacts,
  min,
  max,
  count,
  onCount,
}: {
  legend: string;
  hint?: string;
  /** An email or phone for each too */
  contacts: boolean;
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
        {count} players. {min} to {max} can be on a team.
      </p>
      {/* The first few: enough to show what a row is */}
      {Array.from({ length: Math.min(count, 3) }, (_, i) => (
        <div key={i} className={`grid items-center gap-2 ${contacts ? "grid-cols-[1.5rem_1fr_1fr]" : "grid-cols-[1.5rem_1fr]"}`}>
          <span className="text-sm text-neutral-500 tabular-nums">{i + 1}</span>
          <Input placeholder="Name" aria-label={`Player ${i + 1}'s name`} autoComplete="off" />
          {contacts && <Input placeholder="Email or phone" aria-label={`Player ${i + 1}'s email or phone`} autoComplete="off" />}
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
      {hint && <p className="text-xs text-neutral-500">{hint}</p>}
    </fieldset>
  );
}
